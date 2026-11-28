from __future__ import annotations

import json
from datetime import datetime

import pytest

from tvds_edge.events import (
    EventDeduplicator,
    ViolationEvent,
    ViolationType,
    combine_confidence,
)


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_one_event_per_track_and_type() -> None:
    dedup = EventDeduplicator()
    assert dedup.begin(1, ViolationType.WRONG_SIDE)
    assert not dedup.begin(1, ViolationType.WRONG_SIDE)
    assert dedup.seen(1, ViolationType.WRONG_SIDE)
    # A different type on the same vehicle, or another vehicle, is a separate event.
    assert dedup.begin(1, ViolationType.NO_HELMET)
    assert dedup.begin(2, ViolationType.WRONG_SIDE)
    assert dedup.types_for(1) == (ViolationType.NO_HELMET, ViolationType.WRONG_SIDE)


def test_plate_cooldown_suppresses_reacquired_tracks() -> None:
    clock = FakeClock()
    dedup = EventDeduplicator(plate_cooldown_s=300, clock=clock)
    assert dedup.allow_plate("UP32AB1234", ViolationType.WRONG_SIDE)
    clock.now += 120
    assert not dedup.allow_plate("UP32AB1234", ViolationType.WRONG_SIDE)
    assert dedup.allow_plate("UP32AB1234", ViolationType.RED_LIGHT)  # other type
    assert dedup.allow_plate("UP32CD5678", ViolationType.WRONG_SIDE)  # other plate
    clock.now += 181
    assert dedup.allow_plate("UP32AB1234", ViolationType.WRONG_SIDE)  # cooldown over


def test_forget_track_releases_state() -> None:
    dedup = EventDeduplicator()
    dedup.begin(5, ViolationType.RED_LIGHT)
    dedup.forget_track(5)
    assert not dedup.seen(5, ViolationType.RED_LIGHT)


def test_combine_confidence_uses_minimum() -> None:
    assert combine_confidence(0.9, 0.7) == 0.7
    assert combine_confidence(0.6, 0.95) == 0.6
    assert combine_confidence(1.2, 1.5) == 1.0


def test_form_fields_follow_the_api_contract(make_event) -> None:
    fields = make_event().form_fields()
    assert fields["plate_number"] == "UP32AB1234"
    assert fields["violation_type"] == "WRONG_SIDE"
    assert fields["confidence"] == "0.8000"
    assert fields["detected_at"] == "2026-11-28T10:30:00.000+00:00"
    assert fields["vehicle_class"] == "car"
    metadata = json.loads(fields["metadata"])
    assert metadata["track_id"] == 7
    assert len(metadata["event_id"]) == 32


def test_round_trip_through_dict(make_event) -> None:
    event = make_event(image=b"jpeg")
    restored = ViolationEvent.from_dict(event.to_dict(), image=event.image)
    assert restored == event


@pytest.mark.parametrize(
    "overrides",
    [
        {"plate_number": "up32ab1234"},
        {"plate_number": "UP32 AB"},
        {"confidence": 1.5},
        {"detected_at": datetime(2026, 1, 1)},  # naive
        {"vehicle_class": "tractor"},
        {"violation_type": "SPEEDING"},
    ],
)
def test_event_validation(make_event, overrides) -> None:
    with pytest.raises(ValueError):  # noqa: PT011 - several distinct messages
        make_event(**overrides)
