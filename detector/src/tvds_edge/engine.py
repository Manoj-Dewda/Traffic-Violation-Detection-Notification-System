"""Per-frame violation logic: rules -> pending violations -> OCR voting -> events.

The engine is deliberately free of I/O (no video, no HTTP, no ML imports) so that it
can be tested with fake detections, a fake OCR reader and plain numpy frames.

Lifecycle of a violation:

1. A rule fires for a track. ``(track, type)`` is claimed in the deduplicator, an
   evidence image is rendered from the current frame, and a *pending* violation opens.
2. While pending, the vehicle crop is OCR'd on each processed frame and readings are
   voted per track.
3. The violation is finalized when the vote is ready (``ocr_min_votes`` agreeing reads,
   or one read >= 0.9), after ``plate_wait_frames`` processed frames, or when the
   track is lost. Finalizing with no plate drops the violation (the API requires one).
4. The plate cooldown in the deduplicator suppresses re-reports of the same plate.
"""

from __future__ import annotations

import dataclasses
import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Protocol

import numpy as np

from tvds_edge import __version__
from tvds_edge.config import Settings
from tvds_edge.detection import BBox, Detection
from tvds_edge.events import (
    EventDeduplicator,
    ViolationEvent,
    ViolationType,
    combine_confidence,
)
from tvds_edge.evidence import crop
from tvds_edge.ocr import PlateVoter
from tvds_edge.rules.helmet import HelmetRule, rider_crop
from tvds_edge.rules.red_light import RedLightRule, SignalState
from tvds_edge.rules.wrong_side import WrongSideRule
from tvds_edge.tracking import Track, TrackRegistry

logger = logging.getLogger(__name__)

EvidenceRenderer = Callable[[np.ndarray, Detection, str], bytes | None]


class PlateReaderLike(Protocol):
    def read(self, image: np.ndarray) -> tuple[str, float] | None: ...


@dataclass
class PendingViolation:
    track_id: int
    violation_type: ViolationType
    detection_confidence: float
    detected_at: datetime
    fired_frame: int
    bbox: BBox
    vehicle_class: str
    details: dict[str, Any]
    evidence: bytes | None = None


@dataclass(frozen=True)
class TrackStatus:
    """What the annotator needs to draw one detection."""

    detection: Detection
    plate: str | None
    violations: tuple[ViolationType, ...]


@dataclass
class FrameResult:
    events: list[ViolationEvent] = field(default_factory=list)
    statuses: list[TrackStatus] = field(default_factory=list)
    signal_state: SignalState | None = None


class ViolationEngine:
    def __init__(
        self,
        settings: Settings,
        *,
        wrong_side: WrongSideRule | None = None,
        helmet: HelmetRule | None = None,
        red_light: RedLightRule | None = None,
        plate_reader: PlateReaderLike | None = None,
        render_evidence: EvidenceRenderer | None = None,
        dedup: EventDeduplicator | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._settings = settings
        self._wrong_side = wrong_side
        self._helmet = helmet
        self._red_light = red_light
        self._plate_reader = plate_reader
        self._render_evidence = render_evidence
        self._dedup = dedup or EventDeduplicator(settings.plate_cooldown_s)
        self._clock = clock
        self._registry = TrackRegistry(
            history_size=max(30, settings.wrong_side_min_frames * 3),
            max_missing_frames=settings.track_max_missing,
        )
        self._voters: dict[int, PlateVoter] = {}
        self._pending: dict[tuple[int, ViolationType], PendingViolation] = {}

    @property
    def pending_count(self) -> int:
        return len(self._pending)

    def process(
        self, frame: np.ndarray, detections: Sequence[Detection], frame_index: int
    ) -> FrameResult:
        """Process one frame. ``frame_index`` counts *processed* frames."""
        now = self._clock()
        detected_at = datetime.fromtimestamp(now, tz=timezone.utc)
        height, width = frame.shape[:2]
        tracks = self._registry.update(detections, frame_index, now, width, height)
        result = FrameResult(
            signal_state=self._red_light.signal_state(now) if self._red_light else None
        )

        for det in detections:
            if det.track_id is None:
                result.statuses.append(TrackStatus(det, None, ()))
                continue
            track = tracks[det.track_id]
            for vtype, confidence, details in self._evaluate_rules(frame, det, track, now):
                if self._dedup.begin(det.track_id, vtype):
                    self._open_pending(
                        frame, det, track, vtype, confidence, details, detected_at, frame_index
                    )
            if any(key[0] == det.track_id for key in self._pending):
                self._read_plate(frame, det)
            voter = self._voters.get(det.track_id)
            best = voter.best() if voter else None
            result.statuses.append(
                TrackStatus(det, best.plate if best else None, self._dedup.types_for(det.track_id))
            )

        result.events.extend(self._finalize_ready(frame_index))
        for track in self._registry.prune(frame_index):
            result.events.extend(self._close_track(track.track_id))
        return result

    def flush(self) -> list[ViolationEvent]:
        """End of stream: finalize every pending violation with the best plate so far."""
        events: list[ViolationEvent] = []
        for track in self._registry.drain():
            events.extend(self._close_track(track.track_id))
        for key in list(self._pending):  # pending for tracks already pruned (defensive)
            event = self._build_event(self._pending.pop(key))
            if event:
                events.append(event)
        return events

    # ----------------------------------------------------------------- rules

    def _evaluate_rules(
        self, frame: np.ndarray, det: Detection, track: Track, now: float
    ) -> list[tuple[ViolationType, float, dict[str, Any]]]:
        assert det.track_id is not None
        tid = det.track_id
        fired: list[tuple[ViolationType, float, dict[str, Any]]] = []

        if self._wrong_side and not self._dedup.seen(tid, ViolationType.WRONG_SIDE):
            ws = self._wrong_side.check(track)
            if ws:
                fired.append(
                    (ViolationType.WRONG_SIDE, track.mean_confidence, dataclasses.asdict(ws))
                )

        if self._red_light and not self._dedup.seen(tid, ViolationType.RED_LIGHT):
            rl = self._red_light.check(track, now)
            if rl:
                fired.append((ViolationType.RED_LIGHT, det.confidence, dataclasses.asdict(rl)))

        if (
            self._helmet
            and track.vehicle_class == "motorcycle"
            and not self._dedup.seen(tid, ViolationType.NO_HELMET)
        ):
            hr = self._helmet.check(tid, rider_crop(frame, det.bbox))
            if hr:
                # The helmet model's confidence is the detection confidence here.
                fired.append((ViolationType.NO_HELMET, hr.confidence, dataclasses.asdict(hr)))
        return fired

    def _open_pending(
        self,
        frame: np.ndarray,
        det: Detection,
        track: Track,
        vtype: ViolationType,
        confidence: float,
        details: dict[str, Any],
        detected_at: datetime,
        frame_index: int,
    ) -> None:
        assert det.track_id is not None
        evidence: bytes | None = None
        if self._render_evidence is not None:
            try:
                evidence = self._render_evidence(frame, det, f"{vtype.value} #{det.track_id}")
            except Exception:
                logger.exception("Failed to render evidence for track %d", det.track_id)
        logger.info(
            "Track %d (%s): %s detected (conf %.2f), waiting for plate",
            det.track_id,
            track.vehicle_class,
            vtype.value,
            confidence,
        )
        self._pending[(det.track_id, vtype)] = PendingViolation(
            track_id=det.track_id,
            violation_type=vtype,
            detection_confidence=confidence,
            detected_at=detected_at,
            fired_frame=frame_index,
            bbox=det.bbox,
            vehicle_class=track.vehicle_class,
            details=details,
            evidence=evidence,
        )

    # ------------------------------------------------------------------- OCR

    def _read_plate(self, frame: np.ndarray, det: Detection) -> None:
        if self._plate_reader is None or det.track_id is None:
            return
        voter = self._voters.setdefault(det.track_id, PlateVoter())
        if voter.is_ready(self._settings.ocr_min_votes):
            return  # already confident; save the OCR cost
        reading = self._plate_reader.read(crop(frame, det.bbox))
        if reading is not None:
            voter.add(*reading)

    # -------------------------------------------------------------- finalize

    def _finalize_ready(self, frame_index: int) -> list[ViolationEvent]:
        events: list[ViolationEvent] = []
        for key, pending in list(self._pending.items()):
            voter = self._voters.get(pending.track_id)
            ready = voter is not None and voter.is_ready(self._settings.ocr_min_votes)
            timed_out = frame_index - pending.fired_frame >= self._settings.plate_wait_frames
            if ready or timed_out:
                del self._pending[key]
                event = self._build_event(pending)
                if event:
                    events.append(event)
        return events

    def _close_track(self, track_id: int) -> list[ViolationEvent]:
        events: list[ViolationEvent] = []
        for key in [k for k in self._pending if k[0] == track_id]:
            event = self._build_event(self._pending.pop(key))
            if event:
                events.append(event)
        self._voters.pop(track_id, None)
        if self._helmet:
            self._helmet.forget(track_id)
        self._dedup.forget_track(track_id)
        return events

    def _build_event(self, pending: PendingViolation) -> ViolationEvent | None:
        voter = self._voters.get(pending.track_id)
        reading = voter.best() if voter else None
        if reading is None:
            logger.info(
                "Dropping %s for track %d: no readable plate",
                pending.violation_type.value,
                pending.track_id,
            )
            return None
        if not self._dedup.allow_plate(reading.plate, pending.violation_type):
            logger.info(
                "Suppressing repeat %s for %s (plate cooldown)",
                pending.violation_type.value,
                reading.plate,
            )
            return None
        vehicle_class = pending.vehicle_class if pending.vehicle_class != "unknown" else None
        return ViolationEvent(
            plate_number=reading.plate,
            violation_type=pending.violation_type,
            confidence=combine_confidence(pending.detection_confidence, reading.confidence),
            detected_at=pending.detected_at,
            vehicle_class=vehicle_class,
            metadata={
                "track_id": pending.track_id,
                "bbox": list(pending.bbox),
                "detection_confidence": round(pending.detection_confidence, 4),
                "ocr_confidence": reading.confidence,
                "ocr_votes": reading.votes,
                "confidence_method": "min",
                "rule": pending.details,
                "detector_version": __version__,
            },
            image=pending.evidence,
        )
