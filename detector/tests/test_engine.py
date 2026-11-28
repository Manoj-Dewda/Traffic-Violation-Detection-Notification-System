"""End-to-end engine behaviour with fake detections, fake OCR and a fake helmet model."""

from __future__ import annotations

import numpy as np
import pytest

from tvds_edge.config import Settings, split_lanes
from tvds_edge.detection import parse_boxes
from tvds_edge.engine import ViolationEngine
from tvds_edge.events import ViolationType
from tvds_edge.rules.helmet import HelmetRule
from tvds_edge.rules.wrong_side import WrongSideRule

from conftest import det

FRAME = np.zeros((480, 640, 3), dtype=np.uint8)


class FakeReader:
    def __init__(self, readings):
        self.readings = list(readings)
        self.calls = 0

    def read(self, image):
        self.calls += 1
        assert image.size > 0
        return self.readings.pop(0) if self.readings else None


def make_engine(reader, **kwargs) -> ViolationEngine:
    settings = Settings(plate_wait_frames=5, ocr_min_votes=2, track_max_missing=3)
    return ViolationEngine(
        settings,
        wrong_side=WrongSideRule(
            split_lanes(0.5, "up", "down"), min_frames=4, min_displacement=0.1
        ),
        plate_reader=reader,
        render_evidence=lambda frame, d, label: b"jpeg:" + label.encode(),
        clock=lambda: 1_764_325_800.0,
        **kwargs,
    )


def down_left_lane(i: int, track_id: int = 1):
    """A car in the left lane (expected: up) moving down 40 px per frame: wrong side."""
    y = 50 + 40 * i
    return det(track_id, (100, y, 200, y + 80))


def run(engine, frames):
    events = []
    for index, detections in enumerate(frames, start=1):
        events.extend(engine.process(FRAME, detections, index).events)
    return events


def test_wrong_side_vehicle_yields_exactly_one_event() -> None:
    reader = FakeReader([("UP32AB1234", 0.8), ("UP32AB1234", 0.7)])
    engine = make_engine(reader)
    events = run(engine, [[down_left_lane(i)] for i in range(10)])

    assert len(events) == 1
    event = events[0]
    assert event.plate_number == "UP32AB1234"
    assert event.violation_type is ViolationType.WRONG_SIDE
    assert event.vehicle_class == "car"
    assert event.confidence == 0.75  # min(detection 0.9, mean OCR 0.75)
    assert event.image == b"jpeg:WRONG_SIDE #1"
    assert event.metadata["track_id"] == 1
    assert event.metadata["ocr_votes"] == 2
    assert event.metadata["rule"]["lane"] == "left"
    assert event.detected_at.tzinfo is not None
    assert reader.calls == 2  # OCR stops once the vote is ready


def test_correct_direction_produces_nothing() -> None:
    reader = FakeReader([("UP32AB1234", 0.9)] * 10)
    engine = make_engine(reader)
    frames = [[det(1, (100, 400 - 40 * i, 200, 480 - 40 * i))] for i in range(10)]
    assert run(engine, frames) == []
    assert reader.calls == 0  # no pending violation, no OCR cost


def test_no_plate_means_no_event() -> None:
    engine = make_engine(FakeReader([]))
    assert run(engine, [[down_left_lane(i)] for i in range(12)]) == []
    assert engine.pending_count == 0


def test_lost_track_is_finalized_with_best_plate() -> None:
    reader = FakeReader([("UP32CD5678", 0.6)])  # a single, not yet "ready" read
    engine = make_engine(reader)
    frames = [[down_left_lane(i)] for i in range(4)] + [[] for _ in range(5)]
    events = run(engine, frames)
    assert [e.plate_number for e in events] == ["UP32CD5678"]


def test_flush_finalizes_pending_at_end_of_stream() -> None:
    engine = make_engine(FakeReader([("UP32CD5678", 0.6)]))
    assert run(engine, [[down_left_lane(i)] for i in range(4)]) == []
    assert [e.plate_number for e in engine.flush()] == ["UP32CD5678"]


def test_reacquired_vehicle_with_same_plate_is_not_reported_twice() -> None:
    reader = FakeReader([("UP32AB1234", 0.9)] * 2)
    engine = make_engine(reader)
    first = [[down_left_lane(i, track_id=1)] for i in range(5)]
    gap = [[] for _ in range(4)]
    second = [[down_left_lane(i, track_id=2)] for i in range(5)]
    events = run(engine, first + gap + second)
    assert len(events) == 1


def test_untracked_detections_are_reported_but_ignored_by_rules() -> None:
    engine = make_engine(FakeReader([]))
    result = engine.process(FRAME, [det(None, (10, 10, 50, 50))], 1)
    assert result.events == []
    assert result.statuses[0].violations == ()


def test_helmet_rule_only_runs_on_motorcycles() -> None:
    calls = []

    def classifier(image):
        calls.append(image.shape)
        return [("no_helmet", 0.8), ("helmet", 0.9)]

    helmet = HelmetRule(classifier, violation_classes=["no_helmet"], min_frames=2)
    reader = FakeReader([("UP32MC0042", 0.95)])
    engine = make_engine(reader, helmet=helmet)
    bike = [[det(5, (300, 300, 360, 400), class_id=3)] for _ in range(3)]
    car = [[det(6, (400, 300, 500, 400), class_id=2)] for _ in range(3)]
    events = run(engine, bike) + run(engine, car)

    assert [(e.violation_type, e.plate_number, e.vehicle_class) for e in events] == [
        (ViolationType.NO_HELMET, "UP32MC0042", "motorcycle")
    ]
    assert len(calls) == 2  # stops classifying once reported; never runs on the car
    assert calls[0][0] > 100  # crop extended upwards to include the rider's head


def test_helmet_rule_matches_class_names_loosely() -> None:
    rule = HelmetRule(
        lambda img: [("Without Helmet", 0.7)], violation_classes=["without_helmet"], min_frames=1
    )
    assert rule.check(1, np.zeros((10, 10, 3), dtype=np.uint8)) is not None
    weak = HelmetRule(lambda img: [("no_helmet", 0.3)], min_conf=0.5, min_frames=1)
    assert weak.check(1, np.zeros((10, 10, 3), dtype=np.uint8)) is None


class FakeBoxes:
    def __init__(self, xyxy, conf, cls, ids=None):
        self.xyxy, self.conf, self.cls, self.id = (
            np.array(xyxy, dtype=float),
            np.array(conf),
            np.array(cls),
            None if ids is None else np.array(ids),
        )

    def __len__(self):
        return len(self.xyxy)


def test_parse_boxes_filters_vehicle_classes_and_reads_track_ids() -> None:
    boxes = FakeBoxes(
        xyxy=[[0, 0, 10, 10], [5.4, 5.6, 20, 20], [1, 1, 2, 2]],
        conf=[0.9, 0.8, 0.7],
        cls=[2, 0, 3],  # car, person (dropped), motorcycle
        ids=[11, 12, 13],
    )
    detections = parse_boxes(boxes)
    assert [(d.vehicle_class, d.track_id) for d in detections] == [("car", 11), ("motorcycle", 13)]
    assert parse_boxes(FakeBoxes([[0, 0, 4, 4]], [0.5], [7]))[0].track_id is None
    assert parse_boxes(None) == []


@pytest.mark.parametrize("bbox", [(-20, -20, 50, 50), (600, 440, 700, 520)])
def test_engine_handles_boxes_at_frame_edges(bbox) -> None:
    reader = FakeReader([("UP32AB1234", 0.9)])
    engine = make_engine(reader)
    engine.process(FRAME, [det(1, bbox)], 1)  # must not raise
