"""Violation events and de-duplication.

Confidence policy: the confidence reported to the API is
``min(detection_confidence, ocr_confidence)``. An event is only as trustworthy as its
weakest link: a certain detection with an unreadable plate (or vice versa) should not
look certain. ``min`` keeps the value interpretable on the same 0..1 scale as its
inputs, where a product would systematically under-report (0.9 * 0.9 = 0.81).
"""

from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any

MAX_IMAGE_BYTES = 4 * 1024 * 1024
VEHICLE_CLASSES = ("car", "motorcycle", "bus", "truck")
_PLATE_RE = re.compile(r"^[A-Z0-9]+$")


class ViolationType(str, Enum):
    NO_HELMET = "NO_HELMET"
    WRONG_SIDE = "WRONG_SIDE"
    RED_LIGHT = "RED_LIGHT"
    TRIPLE_RIDING = "TRIPLE_RIDING"
    OVERSPEEDING = "OVERSPEEDING"
    NO_SEATBELT = "NO_SEATBELT"


def combine_confidence(detection_confidence: float, ocr_confidence: float) -> float:
    """Combined event confidence: the minimum of detection and OCR confidence."""
    return round(max(0.0, min(1.0, detection_confidence, ocr_confidence)), 4)


@dataclass
class ViolationEvent:
    """A single violation, ready to be sent to ``POST /api/v1/ingest/violations``."""

    plate_number: str
    violation_type: ViolationType
    confidence: float
    detected_at: datetime
    vehicle_class: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    image: bytes | None = field(default=None, repr=False)
    event_id: str = field(default_factory=lambda: uuid.uuid4().hex)

    def __post_init__(self) -> None:
        self.violation_type = ViolationType(self.violation_type)
        if not _PLATE_RE.fullmatch(self.plate_number):
            raise ValueError(f"plate_number must be uppercase alphanumeric: {self.plate_number!r}")
        if not 0.0 <= self.confidence <= 1.0:
            raise ValueError(f"confidence must be within 0..1, got {self.confidence}")
        if self.detected_at.tzinfo is None or self.detected_at.utcoffset() is None:
            raise ValueError("detected_at must be timezone-aware")
        if self.vehicle_class is not None and self.vehicle_class not in VEHICLE_CLASSES:
            raise ValueError(f"vehicle_class must be one of {VEHICLE_CLASSES}")

    def form_fields(self) -> dict[str, str]:
        """Multipart text fields for the ingest endpoint (the image is sent separately)."""
        fields = {
            "plate_number": self.plate_number,
            "violation_type": self.violation_type.value,
            "confidence": f"{self.confidence:.4f}",
            "detected_at": self.detected_at.isoformat(timespec="milliseconds"),
        }
        if self.vehicle_class:
            fields["vehicle_class"] = self.vehicle_class
        metadata = {"event_id": self.event_id, **self.metadata}
        fields["metadata"] = json.dumps(metadata, separators=(",", ":"), default=str)
        return fields

    def to_dict(self) -> dict[str, Any]:
        """JSON-serializable representation (without the image) used by the spool."""
        return {
            "event_id": self.event_id,
            "plate_number": self.plate_number,
            "violation_type": self.violation_type.value,
            "confidence": self.confidence,
            "detected_at": self.detected_at.isoformat(),
            "vehicle_class": self.vehicle_class,
            "metadata": self.metadata,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], image: bytes | None = None) -> ViolationEvent:
        return cls(
            plate_number=data["plate_number"],
            violation_type=ViolationType(data["violation_type"]),
            confidence=float(data["confidence"]),
            detected_at=datetime.fromisoformat(data["detected_at"]),
            vehicle_class=data.get("vehicle_class"),
            metadata=dict(data.get("metadata") or {}),
            image=image,
            event_id=data.get("event_id") or uuid.uuid4().hex,
        )


class EventDeduplicator:
    """Makes sure one vehicle produces one event per violation type.

    Two layers:

    * per ``(track_id, violation_type)``: a tracked vehicle is reported at most once
      for each violation type, no matter how many frames trigger the rule;
    * per ``(plate, violation_type)`` cooldown: if the tracker loses a vehicle and
      re-acquires it under a new track ID, the same plate is not reported again for
      the same violation until ``plate_cooldown_s`` has elapsed.
    """

    def __init__(
        self, plate_cooldown_s: float = 300.0, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._cooldown = plate_cooldown_s
        self._clock = clock
        self._tracks: dict[int, set[ViolationType]] = {}
        self._plates: dict[tuple[str, ViolationType], float] = {}

    def seen(self, track_id: int, violation_type: ViolationType) -> bool:
        return violation_type in self._tracks.get(track_id, ())

    def begin(self, track_id: int, violation_type: ViolationType) -> bool:
        """Claim ``(track, type)``. Returns ``False`` if it was already claimed."""
        types = self._tracks.setdefault(track_id, set())
        if violation_type in types:
            return False
        types.add(violation_type)
        return True

    def types_for(self, track_id: int) -> tuple[ViolationType, ...]:
        return tuple(sorted(self._tracks.get(track_id, ()), key=lambda t: t.value))

    def allow_plate(self, plate: str, violation_type: ViolationType) -> bool:
        """Return ``True`` (and start the cooldown) unless the plate is still cooling down."""
        now = self._clock()
        key = (plate, violation_type)
        last = self._plates.get(key)
        if last is not None and now - last < self._cooldown:
            return False
        self._plates[key] = now
        self._expire(now)
        return True

    def forget_track(self, track_id: int) -> None:
        """Drop per-track state once the tracker has lost the vehicle for good."""
        self._tracks.pop(track_id, None)

    def _expire(self, now: float) -> None:
        if len(self._plates) < 1024:
            return
        self._plates = {k: t for k, t in self._plates.items() if now - t < self._cooldown}
