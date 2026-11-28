from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

import pytest
import responses

from tvds_edge.client import VIOLATIONS_PATH, ApiClient, SendOutcome
from tvds_edge.ocr import normalize_plate
from tvds_edge.simulate import make_event, random_plate, render_evidence, run_simulation

BASE = "https://tvds.test"


def test_random_plates_are_valid_up_plates() -> None:
    rng = random.Random(1)
    for _ in range(200):
        plate = random_plate(rng)
        assert plate.startswith("UP")
        assert normalize_plate(plate) == plate


def test_events_are_realistic() -> None:
    rng = random.Random(7)
    now = datetime.now(timezone.utc)
    for _ in range(200):
        event = make_event(rng, now)
        assert 0.55 <= event.confidence <= 0.99
        assert event.metadata["ocr_confidence"] >= event.confidence
        assert now - timedelta(hours=1) <= event.detected_at <= now
        assert event.metadata["simulated"] is True
        if event.violation_type.value in {"NO_HELMET", "TRIPLE_RIDING"}:
            assert event.vehicle_class == "motorcycle"
        if event.violation_type.value == "NO_SEATBELT":
            assert event.vehicle_class == "car"


def test_render_evidence_produces_jpeg_when_an_imaging_library_exists() -> None:
    pytest.importorskip("PIL")
    image = render_evidence(make_event(random.Random(3), datetime.now(timezone.utc)))
    assert image is not None
    assert image[:2] == b"\xff\xd8"  # JPEG magic


@responses.activate
def test_run_simulation_posts_count_events(tmp_path) -> None:
    responses.post(BASE + VIOLATIONS_PATH, status=201, json={"id": "v", "reference": "R"})
    slept = []
    client = ApiClient(BASE, "tvds_live_x", spool_dir=tmp_path)
    results = run_simulation(
        client, count=3, interval=0.5, with_images=False, rng=random.Random(0), sleep=slept.append
    )
    assert [r.outcome for r in results] == [SendOutcome.CREATED] * 3
    assert len(responses.calls) == 3
    assert slept == [0.5, 0.5]
