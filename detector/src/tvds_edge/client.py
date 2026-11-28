"""Cloud API client with retries, backoff and an offline-first on-disk spool.

Response handling for ``POST /api/v1/ingest/violations``:

=====================  =========================================================
Response               Behaviour
=====================  =========================================================
201                    created
200 ``duplicate``      server already has it: success, not spooled
401 / 403              bad camera key: logged as an error, not retried, not spooled
422 / other 4xx        invalid payload: logged and dropped, not spooled
429                    retried, waiting for ``Retry-After`` when present
5xx, network errors    retried with exponential backoff, then spooled to disk
=====================  =========================================================

Spooled events are stored as ``<id>.json`` (+ ``<id>.jpg``) and re-sent by
:meth:`ApiClient.flush`, which the pipeline calls after every successful heartbeat and
which is also available as ``tvds-edge flush``.
"""

from __future__ import annotations

import json
import logging
import os
import random
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from enum import Enum
from pathlib import Path
from typing import Any

import requests

from tvds_edge import __version__
from tvds_edge.config import Settings
from tvds_edge.events import MAX_IMAGE_BYTES, ViolationEvent

logger = logging.getLogger(__name__)

VIOLATIONS_PATH = "/api/v1/ingest/violations"
HEARTBEAT_PATH = "/api/v1/ingest/heartbeat"
RETRY_AFTER_MAX_S = 300.0


class SendOutcome(str, Enum):
    CREATED = "created"
    DUPLICATE = "duplicate"
    REJECTED = "rejected"  # 4xx: payload problem, dropped
    UNAUTHORIZED = "unauthorized"  # 401/403: bad camera key
    SPOOLED = "spooled"  # transient failure, saved to disk for later
    FAILED = "failed"  # transient failure, caller asked not to spool


@dataclass(frozen=True)
class SendResult:
    outcome: SendOutcome
    status_code: int | None = None
    body: dict[str, Any] | None = None

    @property
    def delivered(self) -> bool:
        return self.outcome in (SendOutcome.CREATED, SendOutcome.DUPLICATE)


@dataclass(frozen=True)
class FlushReport:
    sent: int
    dropped: int
    remaining: int


class _TransientFailure(Exception):
    def __init__(self, reason: str, response: requests.Response | None) -> None:
        super().__init__(reason)
        self.response = response


def heartbeat_payload(
    uptime_s: float, frames_processed: int, fps: float, queue_size: int
) -> dict[str, Any]:
    return {
        "version": __version__,
        "uptime_s": round(uptime_s, 1),
        "frames_processed": int(frames_processed),
        "fps": round(fps, 2),
        "queue_size": int(queue_size),
    }


def parse_retry_after(value: str | None, now: datetime | None = None) -> float | None:
    """Parse a ``Retry-After`` header (delta-seconds or HTTP-date) into seconds."""
    if not value:
        return None
    value = value.strip()
    try:
        seconds = float(value)
    except ValueError:
        try:
            when = parsedate_to_datetime(value)
        except (TypeError, ValueError):
            return None
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        seconds = (when - (now or datetime.now(timezone.utc))).total_seconds()
    return max(0.0, min(seconds, RETRY_AFTER_MAX_S))


def _is_transient(status: int) -> bool:
    return status == 429 or status >= 500


def _json_body(response: requests.Response) -> dict[str, Any] | None:
    try:
        body = response.json()
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


class ApiClient:
    def __init__(
        self,
        base_url: str,
        camera_key: str,
        *,
        spool_dir: Path | str = "spool",
        timeout: float = 10.0,
        max_retries: int = 4,
        backoff_base: float = 1.0,
        backoff_max: float = 30.0,
        max_spool_files: int = 5000,
        session: requests.Session | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        if not base_url:
            raise ValueError("base_url is required")
        self.base_url = base_url.rstrip("/")
        self.spool_dir = Path(spool_dir)
        self._timeout = timeout
        self._max_retries = max_retries
        self._backoff_base = backoff_base
        self._backoff_max = backoff_max
        self._max_spool_files = max_spool_files
        self._sleep = sleep
        self._session = session or requests.Session()
        self._session.headers.update(
            {"Authorization": f"Bearer {camera_key}", "User-Agent": f"tvds-edge/{__version__}"}
        )
        # requests.Session is not guaranteed thread-safe; the dispatcher and heartbeat
        # threads share this client, so serialize the actual HTTP calls.
        self._http_lock = threading.Lock()
        self._flush_lock = threading.Lock()

    @classmethod
    def from_settings(cls, settings: Settings, **kwargs: Any) -> ApiClient:
        settings.require_api()
        return cls(
            settings.api_url,
            settings.camera_key,
            spool_dir=settings.spool_dir,
            timeout=settings.request_timeout,
            max_retries=settings.max_retries,
            backoff_base=settings.backoff_base,
            backoff_max=settings.backoff_max,
            max_spool_files=settings.max_spool_files,
            **kwargs,
        )

    # ------------------------------------------------------------------ HTTP

    def _request(self, method: str, path: str, **kwargs: Any) -> requests.Response:
        with self._http_lock:
            return self._session.request(
                method, self.base_url + path, timeout=self._timeout, **kwargs
            )

    def _backoff_delay(self, attempt: int) -> float:
        delay = min(self._backoff_max, self._backoff_base * (2**attempt))
        return delay * random.uniform(0.5, 1.0)  # jitter avoids synchronized retries

    def _request_with_retry(self, method: str, path: str, **kwargs: Any) -> requests.Response:
        """Return the first non-transient response or raise :class:`_TransientFailure`."""
        reason = "no attempt made"
        response: requests.Response | None = None
        for attempt in range(self._max_retries + 1):
            delay = self._backoff_delay(attempt)
            try:
                response = self._request(method, path, **kwargs)
            except (requests.ConnectionError, requests.Timeout) as exc:
                response = None
                reason = f"{type(exc).__name__}: {exc}"
            else:
                if not _is_transient(response.status_code):
                    return response
                reason = f"HTTP {response.status_code}"
                if response.status_code == 429:
                    retry_after = parse_retry_after(response.headers.get("Retry-After"))
                    if retry_after is not None:
                        delay = retry_after
            if attempt < self._max_retries:
                logger.warning(
                    "%s %s failed (%s); retry %d/%d in %.1fs",
                    method,
                    path,
                    reason,
                    attempt + 1,
                    self._max_retries,
                    delay,
                )
                self._sleep(delay)
        raise _TransientFailure(reason, response)

    # ------------------------------------------------------------ violations

    def send_violation(self, event: ViolationEvent, *, spool_on_failure: bool = True) -> SendResult:
        """Send one violation. Never raises for HTTP/network problems."""
        files: list[tuple[str, tuple[str | None, Any, str | None]]] = [
            (name, (None, value, None)) for name, value in event.form_fields().items()
        ]
        if event.image is not None:
            if len(event.image) > MAX_IMAGE_BYTES:
                logger.warning(
                    "Evidence for %s is %d bytes (> %d); sending without image",
                    event.event_id,
                    len(event.image),
                    MAX_IMAGE_BYTES,
                )
            else:
                files.append(("image", (f"{event.event_id}.jpg", event.image, "image/jpeg")))

        try:
            # Passing every field via ``files`` forces multipart/form-data even without image.
            response = self._request_with_retry("POST", VIOLATIONS_PATH, files=files)
        except _TransientFailure as failure:
            status = failure.response.status_code if failure.response is not None else None
            if spool_on_failure:
                self.spool(event)
                logger.warning(
                    "Could not deliver %s %s (%s); spooled for later",
                    event.violation_type.value,
                    event.plate_number,
                    failure,
                )
                return SendResult(SendOutcome.SPOOLED, status)
            return SendResult(SendOutcome.FAILED, status)

        body = _json_body(response)
        status = response.status_code
        if status in (200, 201):
            if status == 200 and body and body.get("duplicate"):
                logger.info(
                    "Duplicate %s %s (server ref %s)",
                    event.violation_type.value,
                    event.plate_number,
                    body.get("reference"),
                )
                return SendResult(SendOutcome.DUPLICATE, status, body)
            logger.info(
                "Reported %s %s -> %s",
                event.violation_type.value,
                event.plate_number,
                (body or {}).get("reference", "ok"),
            )
            return SendResult(SendOutcome.CREATED, status, body)
        if status in (401, 403):
            logger.error(
                "API rejected the camera key (HTTP %d); check TVDS_CAMERA_KEY. Event %s dropped.",
                status,
                event.event_id,
            )
            return SendResult(SendOutcome.UNAUTHORIZED, status, body)
        logger.error(
            "API rejected event %s with HTTP %d: %s",
            event.event_id,
            status,
            body if body is not None else response.text[:500],
        )
        return SendResult(SendOutcome.REJECTED, status, body)

    # ------------------------------------------------------------- heartbeat

    def send_heartbeat(self, payload: Mapping[str, Any]) -> dict[str, Any] | None:
        """Single-attempt heartbeat (the next one is never far away)."""
        try:
            response = self._request("POST", HEARTBEAT_PATH, json=dict(payload))
        except requests.RequestException as exc:
            logger.warning("Heartbeat failed: %s", exc)
            return None
        if response.status_code in (401, 403):
            logger.error(
                "Heartbeat rejected (HTTP %d); check TVDS_CAMERA_KEY", response.status_code
            )
            return None
        if response.status_code != 200:
            logger.warning("Heartbeat returned HTTP %d", response.status_code)
            return None
        return _json_body(response) or {}

    # ----------------------------------------------------------------- spool

    def spool(self, event: ViolationEvent) -> Path:
        """Persist an event (JSON + optional JPEG) for a later :meth:`flush`."""
        self.spool_dir.mkdir(parents=True, exist_ok=True)
        self._enforce_spool_limit()
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
        stem = f"{stamp}_{event.event_id}"
        record = event.to_dict()
        record["image_file"] = None
        if event.image is not None:
            image_path = self.spool_dir / f"{stem}.jpg"
            image_path.write_bytes(event.image)
            record["image_file"] = image_path.name
        json_path = self.spool_dir / f"{stem}.json"
        tmp_path = json_path.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(record), encoding="utf-8")
        os.replace(tmp_path, json_path)  # the .json appearing is the commit point
        return json_path

    def _spooled(self) -> list[Path]:
        if not self.spool_dir.is_dir():
            return []
        return sorted(self.spool_dir.glob("*.json"))

    def queue_size(self) -> int:
        return len(self._spooled())

    def _enforce_spool_limit(self) -> None:
        files = self._spooled()
        excess = len(files) - self._max_spool_files + 1
        for path in files[: max(0, excess)]:
            logger.warning("Spool full (%d files); discarding oldest %s", len(files), path.name)
            self._delete_spooled(path)

    def _delete_spooled(self, json_path: Path) -> None:
        json_path.with_suffix(".jpg").unlink(missing_ok=True)
        json_path.unlink(missing_ok=True)

    def flush(self, limit: int | None = None) -> FlushReport:
        """Re-send spooled events, oldest first. Stops at the first transient failure."""
        sent = dropped = 0
        with self._flush_lock:
            for json_path in self._spooled()[:limit]:
                try:
                    record = json.loads(json_path.read_text(encoding="utf-8"))
                    image_name = record.get("image_file")
                    image_path = self.spool_dir / image_name if image_name else None
                    image = image_path.read_bytes() if image_path and image_path.exists() else None
                    event = ViolationEvent.from_dict(record, image)
                except (OSError, ValueError, KeyError) as exc:
                    logger.error("Corrupt spool entry %s (%s); moving aside", json_path.name, exc)
                    json_path.rename(json_path.with_suffix(".bad"))
                    dropped += 1
                    continue

                result = self.send_violation(event, spool_on_failure=False)
                if result.delivered:
                    sent += 1
                elif result.outcome is SendOutcome.REJECTED:
                    dropped += 1
                else:
                    # FAILED (API still unreachable) or UNAUTHORIZED (fix the key first):
                    # keep this and everything after it for the next flush.
                    break
                self._delete_spooled(json_path)
        report = FlushReport(sent=sent, dropped=dropped, remaining=self.queue_size())
        if sent or dropped:
            logger.info("Spool flush: %s", report)
        return report
