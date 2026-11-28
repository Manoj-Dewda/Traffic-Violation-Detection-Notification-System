"""Shared fixtures. Nothing here needs torch, ultralytics, easyocr or OpenCV."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from tvds_edge.detection import Detection
from tvds_edge.events import ViolationEvent, ViolationType
from tvds_edge.tracking import Track, TrackPoint


@pytest.fixture
def make_event():
    def _make(**overrides) -> ViolationEvent:
        values = {
            "plate_number": "UP32AB1234",
            "violation_type": ViolationType.WRONG_SIDE,
            "confidence": 0.8,
            "detected_at": datetime(2026, 11, 28, 10, 30, tzinfo=timezone.utc),
            "vehicle_class": "car",
            "metadata": {"track_id": 7},
        }
        values.update(overrides)
        return ViolationEvent(**values)

    return _make


def build_track(points: list[tuple[float, float]], track_id: int = 1, anchors=None) -> Track:
    """A track whose centroids (and anchors) follow ``points`` (normalized)."""
    track = Track(track_id, history_size=100)
    for i, point in enumerate(points):
        anchor = anchors[i] if anchors else point
        track.add(TrackPoint(i, float(i), point, anchor, 0.9), "car")
    return track


def det(track_id: int | None, bbox, class_id: int = 2, conf: float = 0.9) -> Detection:
    return Detection(tuple(bbox), class_id, conf, track_id)
