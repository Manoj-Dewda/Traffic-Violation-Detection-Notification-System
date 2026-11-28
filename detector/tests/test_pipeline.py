"""Pipeline glue (video loop, frame skip, dispatch, heartbeat) with a fake OpenCV."""

from __future__ import annotations

import types
from pathlib import Path

import numpy as np
import pytest

from tvds_edge import _cv
from tvds_edge.client import SendOutcome, SendResult
from tvds_edge.config import Settings, split_lanes
from tvds_edge.engine import ViolationEngine
from tvds_edge.pipeline import (
    EventDispatcher,
    HeartbeatThread,
    Pipeline,
    PipelineStats,
    is_live_source,
)
from tvds_edge.rules.wrong_side import WrongSideRule

from conftest import det


class RecordingSink:
    def __init__(self, fail: bool = False) -> None:
        self.sent: list = []
        self.spooled: list = []
        self.fail = fail

    def send_violation(self, event) -> SendResult:
        if self.fail:
            raise RuntimeError("boom")
        self.sent.append(event)
        return SendResult(SendOutcome.CREATED, 201)

    def spool(self, event) -> Path | None:
        self.spooled.append(event)
        return None


class FakeCapture:
    def __init__(self, frames: int) -> None:
        self.remaining = frames
        self.released = False

    def isOpened(self) -> bool:
        return True

    def set(self, *_args) -> None:
        pass

    def get(self, _prop) -> float:
        return 25.0

    def read(self):
        if self.remaining == 0:
            return False, None
        self.remaining -= 1
        return True, np.zeros((480, 640, 3), dtype=np.uint8)

    def release(self) -> None:
        self.released = True


class FakeReader:
    def read(self, _image):
        return ("UP32AB1234", 0.95)


class WrongWayDetector:
    """Reports one car in the left lane moving down (against the expected 'up')."""

    def __init__(self) -> None:
        self.calls = 0

    def track(self, _frame):
        y = 20 + 30 * self.calls
        self.calls += 1
        return [det(1, (100, y, 200, y + 80))]


@pytest.fixture
def fake_cv2(monkeypatch):
    capture = FakeCapture(frames=20)
    module = types.SimpleNamespace(
        VideoCapture=lambda _target: capture,
        CAP_PROP_BUFFERSIZE=38,
        CAP_PROP_FPS=5,
        destroyAllWindows=lambda: None,
        capture=capture,
    )
    monkeypatch.setattr(_cv, "import_cv2", lambda: module)
    monkeypatch.setattr("signal.signal", lambda *_args: None)
    return module


def test_pipeline_runs_video_and_dispatches_one_event(fake_cv2, monkeypatch) -> None:
    settings = Settings(source="clip.mp4", frame_skip=1, plate_wait_frames=5)
    detector = WrongWayDetector()
    engine = ViolationEngine(
        settings,
        wrong_side=WrongSideRule(split_lanes(0.5, "up", "down"), min_frames=4),
        plate_reader=FakeReader(),
    )
    sink = RecordingSink()
    pipeline = Pipeline(settings, sink)
    monkeypatch.setattr(pipeline, "_build_engine", lambda: (detector, engine))

    stats = pipeline.run()

    assert detector.calls == 10  # 20 frames with frame_skip=1
    assert stats.frames_processed == 10
    assert [e.plate_number for e in sink.sent] == ["UP32AB1234"]
    assert stats.events_emitted == 1
    assert fake_cv2.capture.released


def test_dispatcher_spools_on_unexpected_errors(make_event) -> None:
    sink = RecordingSink(fail=True)
    dispatcher = EventDispatcher(sink)
    dispatcher.start()
    event = make_event()
    dispatcher.submit(event)
    dispatcher.stop(timeout=5)
    assert sink.spooled == [event]


def test_dispatcher_spools_when_queue_is_full(make_event) -> None:
    sink = RecordingSink()
    dispatcher = EventDispatcher(sink, max_queue=1)  # not started: nothing drains it
    first, second = make_event(), make_event()
    dispatcher.submit(first)
    dispatcher.submit(second)
    assert sink.spooled == [second]


def test_heartbeat_flushes_spool_after_success() -> None:
    class FakeClient:
        def __init__(self) -> None:
            self.payloads: list[dict] = []
            self.flushed = 0

        def queue_size(self) -> int:
            return 2

        def send_heartbeat(self, payload):
            self.payloads.append(payload)
            return {"ok": True}

        def flush(self):
            self.flushed += 1

    client = FakeClient()
    stats = PipelineStats()
    stats.record_frame()
    HeartbeatThread(client, stats, interval=60).beat()  # type: ignore[arg-type]
    assert client.flushed == 1
    assert client.payloads[0]["frames_processed"] == 1
    assert client.payloads[0]["queue_size"] == 2


def test_stats_fps() -> None:
    now = [0.0]
    stats = PipelineStats(clock=lambda: now[0])
    for _ in range(5):
        now[0] += 0.1
        stats.record_frame()
    uptime, frames, fps = stats.snapshot()
    assert frames == 5
    assert fps == pytest.approx(10.0)
    assert uptime == pytest.approx(0.5)


@pytest.mark.parametrize(
    ("source", "live"),
    [("0", True), ("rtsp://cam/1", True), ("https://cam/mjpeg", True), ("video.mp4", False)],
)
def test_is_live_source(source: str, live: bool) -> None:
    assert is_live_source(source) is live
