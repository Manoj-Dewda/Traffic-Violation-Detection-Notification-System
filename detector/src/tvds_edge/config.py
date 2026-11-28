"""Typed runtime settings, loaded from environment variables and overridden by CLI flags.

Every setting is read from ``TVDS_<NAME>``. A couple of settings also accept a bare
legacy name (``HELMET_MODEL_PATH``, ``HEARTBEAT_INTERVAL``) for convenience.

Geometry (lanes, stop line) is expressed in *normalized* frame coordinates, where
``(0, 0)`` is the top-left corner and ``(1, 1)`` the bottom-right. This keeps the
configuration independent of the camera resolution.
"""

from __future__ import annotations

import dataclasses
import json
import logging
import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, TypeVar

logger = logging.getLogger(__name__)

ENV_PREFIX = "TVDS_"
DIRECTIONS = ("up", "down", "left", "right")
CAMERA_KEY_PREFIX = "tvds_live_"

# Bare (unprefixed) names that are accepted as fallbacks.
_ALIASES: dict[str, str] = {
    "HELMET_MODEL_PATH": "HELMET_MODEL_PATH",
    "HEARTBEAT_INTERVAL": "HEARTBEAT_INTERVAL",
}

Point = tuple[float, float]
T = TypeVar("T")


class ConfigError(ValueError):
    """Raised when a setting is missing or malformed."""


def _check_direction(direction: str, what: str) -> None:
    if direction not in DIRECTIONS:
        raise ConfigError(f"{what} must be one of {', '.join(DIRECTIONS)}; got {direction!r}")


@dataclass(frozen=True)
class Lane:
    """A lane region with the direction traffic is expected to move in."""

    name: str
    polygon: tuple[Point, ...]
    expected_direction: str


@dataclass(frozen=True)
class StopLine:
    """A stop line segment; crossing it in ``direction`` while the signal is RED is a violation."""

    start: Point
    end: Point
    direction: str


def split_lanes(split_x: float, left: str, right: str) -> tuple[Lane, ...]:
    """Two lanes divided by a vertical line at ``split_x`` (normalized)."""
    if not 0.0 < split_x < 1.0:
        raise ConfigError(f"split_x must be between 0 and 1 (exclusive), got {split_x}")
    _check_direction(left, "left lane direction")
    _check_direction(right, "right lane direction")
    return (
        Lane("left", ((0.0, 0.0), (split_x, 0.0), (split_x, 1.0), (0.0, 1.0)), left),
        Lane("right", ((split_x, 0.0), (1.0, 0.0), (1.0, 1.0), (split_x, 1.0)), right),
    )


# Vehicles keep left in India: with the camera looking along the road, traffic in the
# left half moves away from the camera ("up") and traffic in the right half moves
# towards it ("down"). Override with TVDS_LANES for any real camera.
DEFAULT_LANES: tuple[Lane, ...] = split_lanes(0.5, "up", "down")


@dataclass(frozen=True)
class Settings:
    """All runtime configuration for the edge service."""

    # --- Cloud API ---------------------------------------------------------
    api_url: str = ""
    camera_key: str = ""
    spool_dir: Path = Path("spool")
    request_timeout: float = 10.0
    max_retries: int = 4
    backoff_base: float = 1.0
    backoff_max: float = 30.0
    max_spool_files: int = 5000
    heartbeat_interval: float = 60.0

    # --- Video source and vehicle model -----------------------------------
    source: str = "0"
    model_path: str = "yolov8n.pt"
    tracker: str = "bytetrack.yaml"
    device: str | None = None
    conf: float = 0.4
    frame_skip: int = 0
    show: bool = False
    output: Path | None = None

    # --- Wrong-side rule ---------------------------------------------------
    lanes: tuple[Lane, ...] = DEFAULT_LANES
    wrong_side_min_frames: int = 8
    wrong_side_min_displacement: float = 0.08

    # --- Helmet rule (needs a trained helmet model) -------------------------
    helmet_model_path: Path | None = None
    helmet_violation_classes: tuple[str, ...] = ("no_helmet", "without_helmet")
    helmet_conf: float = 0.5
    helmet_min_frames: int = 3

    # --- Red-light rule ------------------------------------------------------
    stop_line: StopLine | None = None
    signal: str = ""

    # --- OCR and event handling ---------------------------------------------
    ocr_gpu: bool = False
    ocr_min_conf: float = 0.3
    ocr_min_votes: int = 2
    ocr_model_dir: Path | None = None
    plate_wait_frames: int = 45
    plate_cooldown_s: float = 300.0
    track_max_missing: int = 30

    log_level: str = "INFO"

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        """Build settings from environment variables (``os.environ`` by default)."""
        r = _EnvReader(os.environ if env is None else env)
        d = cls()  # defaults
        settings = cls(
            api_url=r.get("API_URL", d.api_url, str).rstrip("/"),
            camera_key=r.get("CAMERA_KEY", d.camera_key, str),
            spool_dir=r.get("SPOOL_DIR", d.spool_dir, Path),
            request_timeout=r.get("REQUEST_TIMEOUT", d.request_timeout, float),
            max_retries=r.get("MAX_RETRIES", d.max_retries, int),
            backoff_base=r.get("BACKOFF_BASE", d.backoff_base, float),
            backoff_max=r.get("BACKOFF_MAX", d.backoff_max, float),
            max_spool_files=r.get("MAX_SPOOL_FILES", d.max_spool_files, int),
            heartbeat_interval=r.get("HEARTBEAT_INTERVAL", d.heartbeat_interval, float),
            source=r.get("SOURCE", d.source, str),
            model_path=r.get("MODEL_PATH", d.model_path, str),
            tracker=r.get("TRACKER", d.tracker, str),
            device=r.get("DEVICE", d.device, str),
            conf=r.get("CONF", d.conf, float),
            frame_skip=r.get("FRAME_SKIP", d.frame_skip, int),
            show=r.get("SHOW", d.show, parse_bool),
            output=r.get("OUTPUT", d.output, Path),
            lanes=r.get("LANES", d.lanes, parse_lanes),
            wrong_side_min_frames=r.get("WRONG_SIDE_MIN_FRAMES", d.wrong_side_min_frames, int),
            wrong_side_min_displacement=r.get(
                "WRONG_SIDE_MIN_DISPLACEMENT", d.wrong_side_min_displacement, float
            ),
            helmet_model_path=r.get("HELMET_MODEL_PATH", d.helmet_model_path, Path),
            helmet_violation_classes=r.get(
                "HELMET_VIOLATION_CLASSES", d.helmet_violation_classes, parse_csv
            ),
            helmet_conf=r.get("HELMET_CONF", d.helmet_conf, float),
            helmet_min_frames=r.get("HELMET_MIN_FRAMES", d.helmet_min_frames, int),
            stop_line=r.get("STOP_LINE", d.stop_line, parse_stop_line),
            signal=r.get("SIGNAL", d.signal, str),
            ocr_gpu=r.get("OCR_GPU", d.ocr_gpu, parse_bool),
            ocr_min_conf=r.get("OCR_MIN_CONF", d.ocr_min_conf, float),
            ocr_min_votes=r.get("OCR_MIN_VOTES", d.ocr_min_votes, int),
            ocr_model_dir=r.get("OCR_MODEL_DIR", d.ocr_model_dir, Path),
            plate_wait_frames=r.get("PLATE_WAIT_FRAMES", d.plate_wait_frames, int),
            plate_cooldown_s=r.get("PLATE_COOLDOWN_S", d.plate_cooldown_s, float),
            track_max_missing=r.get("TRACK_MAX_MISSING", d.track_max_missing, int),
            log_level=r.get("LOG_LEVEL", d.log_level, str).upper(),
        )
        settings.validate()
        return settings

    def with_overrides(self, **overrides: Any) -> Settings:
        """Return a copy with every non-``None`` override applied (used for CLI flags)."""
        changes = {key: value for key, value in overrides.items() if value is not None}
        unknown = set(changes) - {f.name for f in dataclasses.fields(self)}
        if unknown:
            raise ConfigError(f"Unknown setting(s): {', '.join(sorted(unknown))}")
        if "api_url" in changes:
            changes["api_url"] = str(changes["api_url"]).rstrip("/")
        updated = dataclasses.replace(self, **changes)
        updated.validate()
        return updated

    def validate(self) -> None:
        """Raise :class:`ConfigError` if any value is out of range."""
        _check_range("conf", self.conf, 0.0, 1.0, low_inclusive=False)
        _check_range("helmet_conf", self.helmet_conf, 0.0, 1.0, low_inclusive=False)
        _check_range("ocr_min_conf", self.ocr_min_conf, 0.0, 1.0)
        _check_range("wrong_side_min_displacement", self.wrong_side_min_displacement, 0.0, 1.0)
        for name in ("frame_skip", "max_retries"):
            if getattr(self, name) < 0:
                raise ConfigError(f"{name} must be >= 0")
        for name in (
            "wrong_side_min_frames",
            "helmet_min_frames",
            "ocr_min_votes",
            "plate_wait_frames",
            "track_max_missing",
            "max_spool_files",
        ):
            if getattr(self, name) < 1:
                raise ConfigError(f"{name} must be >= 1")
        for name in ("request_timeout", "heartbeat_interval", "backoff_max"):
            if getattr(self, name) <= 0:
                raise ConfigError(f"{name} must be > 0")
        if self.backoff_base < 0 or self.plate_cooldown_s < 0:
            raise ConfigError("backoff_base and plate_cooldown_s must be >= 0")
        if self.log_level not in {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}:
            raise ConfigError(f"Invalid log level: {self.log_level}")
        if self.api_url and not self.api_url.startswith(("http://", "https://")):
            raise ConfigError(f"TVDS_API_URL must start with http:// or https://: {self.api_url}")
        if self.signal:
            from tvds_edge.rules.red_light import parse_signal  # local: avoid import cycle

            parse_signal(self.signal)

    def require_api(self) -> None:
        """Ensure the settings needed to talk to the cloud API are present."""
        missing = [
            env
            for env, value in (("TVDS_API_URL", self.api_url), ("TVDS_CAMERA_KEY", self.camera_key))
            if not value
        ]
        if missing:
            raise ConfigError(f"Missing required setting(s): {', '.join(missing)}")
        if not self.camera_key.startswith(CAMERA_KEY_PREFIX):
            logger.warning(
                "Camera key does not look like a '%s...' key; the API will probably reject it",
                CAMERA_KEY_PREFIX,
            )


class _EnvReader:
    def __init__(self, env: Mapping[str, str]) -> None:
        self._env = env

    def get(self, name: str, default: T, parse: Callable[[str], Any]) -> T:
        raw = self._env.get(ENV_PREFIX + name)
        if raw is None and name in _ALIASES:
            raw = self._env.get(_ALIASES[name])
        if raw is None or raw.strip() == "":
            return default
        try:
            return parse(raw.strip())
        except ConfigError as exc:
            raise ConfigError(f"{ENV_PREFIX}{name}: {exc}") from exc
        except (ValueError, TypeError) as exc:
            raise ConfigError(f"{ENV_PREFIX}{name}: invalid value {raw!r} ({exc})") from exc


def parse_bool(value: str) -> bool:
    lowered = value.strip().lower()
    if lowered in {"1", "true", "yes", "on"}:
        return True
    if lowered in {"0", "false", "no", "off"}:
        return False
    raise ConfigError(f"expected a boolean, got {value!r}")


def parse_csv(value: str) -> tuple[str, ...]:
    items = tuple(part.strip() for part in value.split(",") if part.strip())
    if not items:
        raise ConfigError("expected a comma-separated list")
    return items


def parse_lanes(value: str) -> tuple[Lane, ...]:
    """Parse lane configuration.

    Accepted forms (as a JSON string, or a path to a JSON file):

    * ``"off"`` / ``"none"``: disable the wrong-side rule.
    * ``{"split_x": 0.5, "left": "up", "right": "down"}``: two lanes split vertically.
    * ``[{"name": "inbound", "polygon": [[x, y], ...], "direction": "up"}, ...]``
    """
    text = value.strip()
    if text.lower() in {"off", "none", "disabled"}:
        return ()
    data = _load_json_or_file(text)
    if isinstance(data, dict):
        if "split_x" not in data:
            raise ConfigError("lane object must contain 'split_x' (or use a list of polygons)")
        return split_lanes(
            float(data["split_x"]), str(data.get("left", "up")), str(data.get("right", "down"))
        )
    if not isinstance(data, list) or not data:
        raise ConfigError("lanes must be a split object or a non-empty list of polygons")
    lanes: list[Lane] = []
    for index, item in enumerate(data):
        if not isinstance(item, dict):
            raise ConfigError(f"lane #{index} must be an object")
        polygon = tuple(_parse_point(p, f"lane #{index} polygon") for p in item.get("polygon", []))
        if len(polygon) < 3:
            raise ConfigError(f"lane #{index} polygon needs at least 3 points")
        direction = str(item.get("direction", ""))
        _check_direction(direction, f"lane #{index} direction")
        lanes.append(Lane(str(item.get("name", f"lane{index}")), polygon, direction))
    return tuple(lanes)


def parse_stop_line(value: str) -> StopLine | None:
    """Parse ``{"line": [[x1, y1], [x2, y2]], "direction": "up"}`` (JSON or file path)."""
    text = value.strip()
    if text.lower() in {"off", "none", "disabled"}:
        return None
    data = _load_json_or_file(text)
    if not isinstance(data, dict):
        raise ConfigError("stop line must be an object with 'line' and 'direction'")
    line = data.get("line")
    if not isinstance(line, list) or len(line) != 2:
        raise ConfigError("stop line 'line' must contain exactly two points")
    direction = str(data.get("direction", ""))
    _check_direction(direction, "stop line direction")
    return StopLine(
        _parse_point(line[0], "stop line"), _parse_point(line[1], "stop line"), direction
    )


def _load_json_or_file(text: str) -> Any:
    if not text.startswith(("{", "[")):
        path = Path(text).expanduser()
        if not path.is_file():
            raise ConfigError(f"expected JSON or a path to a JSON file, got {text!r}")
        text = path.read_text(encoding="utf-8")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise ConfigError(f"invalid JSON: {exc}") from exc


def _parse_point(raw: Any, what: str) -> Point:
    if not isinstance(raw, (list, tuple)) or len(raw) != 2:
        raise ConfigError(f"{what}: points must be [x, y] pairs")
    x, y = float(raw[0]), float(raw[1])
    if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
        raise ConfigError(f"{what}: coordinates must be normalized to 0..1, got [{x}, {y}]")
    return (x, y)


def _check_range(
    name: str, value: float, low: float, high: float, *, low_inclusive: bool = True
) -> None:
    ok_low = value >= low if low_inclusive else value > low
    if not ok_low or value > high:
        bracket = "[" if low_inclusive else "("
        raise ConfigError(f"{name} must be in {bracket}{low}, {high}], got {value}")
