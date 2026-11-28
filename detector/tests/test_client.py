from __future__ import annotations

import json
from email.message import Message
from pathlib import Path

import pytest
import requests
import responses

from tvds_edge.client import (
    HEARTBEAT_PATH,
    VIOLATIONS_PATH,
    ApiClient,
    SendOutcome,
    heartbeat_payload,
    parse_retry_after,
)

BASE = "https://tvds.test"
URL = BASE + VIOLATIONS_PATH
KEY = "tvds_live_testkey"


class SleepRecorder:
    def __init__(self) -> None:
        self.calls: list[float] = []

    def __call__(self, seconds: float) -> None:
        self.calls.append(seconds)


@pytest.fixture
def sleeps() -> SleepRecorder:
    return SleepRecorder()


@pytest.fixture
def client(tmp_path: Path, sleeps: SleepRecorder) -> ApiClient:
    return ApiClient(BASE, KEY, spool_dir=tmp_path / "spool", max_retries=3, sleep=sleeps)


def multipart_parts(request) -> dict[str, tuple[str | None, str | None, bytes]]:
    """Parse a multipart body into {name: (filename, content_type, payload)}."""
    content_type = request.headers["Content-Type"]
    assert content_type.startswith("multipart/form-data")
    body = request.body if isinstance(request.body, bytes) else request.body.encode()
    boundary = content_type.split("boundary=")[1].encode()
    parts: dict[str, tuple[str | None, str | None, bytes]] = {}
    for chunk in body.split(b"--" + boundary):
        if b"\r\n\r\n" not in chunk:
            continue
        raw_headers, payload = chunk.split(b"\r\n\r\n", 1)
        message = Message()
        for line in raw_headers.decode().strip().split("\r\n"):
            key, _, value = line.partition(":")
            message[key.strip()] = value.strip()
        name = message.get_param("name", header="content-disposition")
        filename = message.get_param("filename", header="content-disposition")
        parts[str(name)] = (filename, message.get("Content-Type"), payload[:-2])
    return parts


@responses.activate
def test_created_sends_multipart_with_bearer_auth(client, make_event) -> None:
    responses.post(
        URL,
        status=201,
        json={"id": "v1", "reference": "TVD-1", "status": "PENDING", "challanNumber": None},
    )
    result = client.send_violation(make_event(image=b"\xff\xd8jpeg"))

    assert result.outcome is SendOutcome.CREATED
    assert result.body["reference"] == "TVD-1"
    request = responses.calls[0].request
    assert request.headers["Authorization"] == f"Bearer {KEY}"
    parts = multipart_parts(request)
    assert parts["plate_number"][2] == b"UP32AB1234"
    assert parts["violation_type"][2] == b"WRONG_SIDE"
    assert parts["confidence"][2] == b"0.8000"
    assert parts["detected_at"][2] == b"2026-11-28T10:30:00.000+00:00"
    assert parts["vehicle_class"][2] == b"car"
    assert json.loads(parts["metadata"][2])["track_id"] == 7
    filename, content_type, payload = parts["image"]
    assert filename.endswith(".jpg")
    assert content_type == "image/jpeg"
    assert payload == b"\xff\xd8jpeg"


@responses.activate
def test_multipart_even_without_image(client, make_event) -> None:
    responses.post(URL, status=201, json={"id": "v1", "reference": "R"})
    client.send_violation(make_event())
    parts = multipart_parts(responses.calls[0].request)
    assert "image" not in parts
    assert parts["plate_number"][0] is None  # a plain field, not a file


@responses.activate
def test_duplicate_is_success_and_not_spooled(client, make_event) -> None:
    responses.post(URL, status=200, json={"duplicate": True, "id": "v1", "reference": "R"})
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.DUPLICATE
    assert result.delivered
    assert client.queue_size() == 0


@responses.activate
def test_retries_5xx_then_succeeds(client, sleeps, make_event) -> None:
    responses.post(URL, status=503)
    responses.post(URL, status=502)
    responses.post(URL, status=201, json={"id": "v1", "reference": "R"})
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.CREATED
    assert len(responses.calls) == 3
    assert len(sleeps.calls) == 2
    assert sleeps.calls[1] > sleeps.calls[0] * 0.9  # exponential (with jitter)


@responses.activate
def test_persistent_5xx_is_spooled(client, sleeps, make_event) -> None:
    responses.post(URL, status=500)
    result = client.send_violation(make_event(image=b"jpeg"))
    assert result.outcome is SendOutcome.SPOOLED
    assert result.status_code == 500
    assert len(responses.calls) == 4  # 1 + max_retries
    assert len(sleeps.calls) == 3
    assert client.queue_size() == 1
    assert len(list(client.spool_dir.glob("*.jpg"))) == 1


@responses.activate
def test_connection_error_is_retried_then_spooled(client, make_event) -> None:
    responses.post(URL, body=requests.ConnectionError("network down"))
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.SPOOLED
    assert result.status_code is None
    assert len(responses.calls) == 4
    assert client.queue_size() == 1


@responses.activate
def test_422_is_dropped_without_retry_or_spool(client, sleeps, make_event) -> None:
    responses.post(URL, status=422, json={"error": "invalid", "issues": [{"path": "plate"}]})
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.REJECTED
    assert result.body["issues"]
    assert len(responses.calls) == 1
    assert sleeps.calls == []
    assert client.queue_size() == 0


@responses.activate
def test_401_is_not_retried_or_spooled(client, sleeps, make_event, caplog) -> None:
    responses.post(URL, status=401, json={"error": "unauthorized"})
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.UNAUTHORIZED
    assert len(responses.calls) == 1
    assert sleeps.calls == []
    assert client.queue_size() == 0
    assert "TVDS_CAMERA_KEY" in caplog.text


@responses.activate
def test_429_honours_retry_after(client, sleeps, make_event) -> None:
    responses.post(URL, status=429, headers={"Retry-After": "7"})
    responses.post(URL, status=201, json={"id": "v1", "reference": "R"})
    result = client.send_violation(make_event())
    assert result.outcome is SendOutcome.CREATED
    assert sleeps.calls == [7.0]


@responses.activate
def test_429_exhausted_is_spooled(client, make_event) -> None:
    responses.post(URL, status=429)
    assert client.send_violation(make_event()).outcome is SendOutcome.SPOOLED


def test_parse_retry_after() -> None:
    from datetime import datetime, timezone

    now = datetime(2026, 11, 28, 10, 0, 0, tzinfo=timezone.utc)
    assert parse_retry_after("5") == 5.0
    assert parse_retry_after("Sat, 28 Nov 2026 10:00:30 GMT", now=now) == 30.0
    assert parse_retry_after("Sat, 28 Nov 2026 09:00:00 GMT", now=now) == 0.0
    assert parse_retry_after("99999") == 300.0  # capped
    assert parse_retry_after("soon") is None
    assert parse_retry_after(None) is None


@responses.activate
def test_spool_and_flush_round_trip(client, make_event) -> None:
    responses.post(URL, status=503)
    first = make_event(plate_number="UP32AB0001", image=b"img-1")
    second = make_event(plate_number="UP32AB0002")
    client.send_violation(first)
    client.send_violation(second)
    assert client.queue_size() == 2

    responses.reset()
    responses.post(URL, status=201, json={"id": "v", "reference": "R"})
    report = client.flush()
    assert (report.sent, report.dropped, report.remaining) == (2, 0, 0)
    assert list(client.spool_dir.iterdir()) == []

    sent = [multipart_parts(call.request) for call in responses.calls]
    assert [p["plate_number"][2] for p in sent] == [b"UP32AB0001", b"UP32AB0002"]  # FIFO
    assert sent[0]["image"][2] == b"img-1"
    assert "image" not in sent[1]
    # The original event id survives the spool, so the server can recognise replays.
    assert json.loads(sent[0]["metadata"][2])["event_id"] == first.event_id


@responses.activate
def test_flush_stops_when_api_still_down(client, make_event) -> None:
    for i in range(3):
        client.spool(make_event(plate_number=f"UP32AB000{i}"))
    responses.post(URL, status=503)
    report = client.flush()
    assert (report.sent, report.remaining) == (0, 3)
    assert len(responses.calls) == 4  # retried the first one only, then gave up


@responses.activate
def test_flush_drops_rejected_and_keeps_on_unauthorized(client, make_event) -> None:
    for i in range(3):
        client.spool(make_event(plate_number=f"UP32AB000{i}"))
    responses.post(URL, status=201, json={"id": "v", "reference": "R"})
    responses.post(URL, status=422, json={"error": "bad", "issues": []})
    responses.post(URL, status=401)
    report = client.flush()
    assert (report.sent, report.dropped, report.remaining) == (1, 1, 1)


def test_flush_moves_corrupt_entries_aside(client) -> None:
    client.spool_dir.mkdir(parents=True)
    (client.spool_dir / "broken.json").write_text("{nope")
    report = client.flush()
    assert report.dropped == 1
    assert (client.spool_dir / "broken.bad").exists()
    assert client.queue_size() == 0


def test_spool_limit_discards_oldest(tmp_path, make_event) -> None:
    client = ApiClient(BASE, KEY, spool_dir=tmp_path, max_spool_files=2)
    paths = [client.spool(make_event(plate_number=f"UP32AB000{i}")) for i in range(3)]
    assert client.queue_size() == 2
    assert not paths[0].exists()


@responses.activate
def test_heartbeat(client) -> None:
    responses.post(BASE + HEARTBEAT_PATH, status=200, json={"ok": True, "camera": {"id": "c1"}})
    reply = client.send_heartbeat(heartbeat_payload(12.34, 100, 9.876, 2))
    assert reply == {"ok": True, "camera": {"id": "c1"}}
    request = responses.calls[0].request
    assert request.headers["Authorization"] == f"Bearer {KEY}"
    body = json.loads(request.body)
    assert set(body) == {"version", "uptime_s", "frames_processed", "fps", "queue_size"}
    assert body["frames_processed"] == 100
    assert body["queue_size"] == 2
    assert body["fps"] == 9.88


@responses.activate
def test_heartbeat_failures_return_none(client) -> None:
    responses.post(BASE + HEARTBEAT_PATH, status=401)
    assert client.send_heartbeat(heartbeat_payload(0, 0, 0, 0)) is None
    responses.replace(responses.POST, BASE + HEARTBEAT_PATH, body=requests.ConnectionError())
    assert client.send_heartbeat(heartbeat_payload(0, 0, 0, 0)) is None
