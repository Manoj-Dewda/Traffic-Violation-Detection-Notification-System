"""The `run` pipeline: video source -> detection/tracking -> rules/OCR -> API.

Threads:

* main thread: reads frames, runs the models and the :class:`ViolationEngine`,
  annotates, writes the output video and shows the preview window;
* ``tvds-dispatch``: sends events through the sink so a slow network never stalls
  the frame loop (events are spooled to disk if its queue overflows);
* ``tvds-heartbeat``: reports health every ``heartbeat_interval`` seconds and flushes
  the spool once the API is reachable again.
"""

from __future__ import annotations

import contextlib
import logging
import queue
import signal
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from tvds_edge.client import ApiClient, SendOutcome, SendResult, heartbeat_payload
from tvds_edge.config import Settings
from tvds_edge.events import ViolationEvent

logger = logging.getLogger(__name__)

STREAM_PREFIXES = ("rtsp://", "rtsps://", "rtmp://", "http://", "https://")
WINDOW_NAME = "TVDS edge"


class EventSink(Protocol):
    def send_violation(self, event: ViolationEvent) -> SendResult: ...

    def spool(self, event: ViolationEvent) -> Path | None: ...


class DryRunSink:
    """Logs events instead of sending them (``run --dry-run``)."""

    def send_violation(self, event: ViolationEvent) -> SendResult:
        logger.info(
            "[dry-run] %s plate=%s conf=%.2f class=%s image=%s",
            event.violation_type.value,
            event.plate_number,
            event.confidence,
            event.vehicle_class,
            f"{len(event.image)}B" if event.image else "none",
        )
        return SendResult(SendOutcome.CREATED)

    def spool(self, event: ViolationEvent) -> Path | None:
        logger.info("[dry-run] would spool %s", event.event_id)
        return None


class PipelineStats:
    """Thread-safe counters reported by the heartbeat."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._started = clock()
        self._last: float | None = None
        self.frames_processed = 0
        self.events_emitted = 0
        self.fps = 0.0

    def record_frame(self) -> None:
        now = self._clock()
        with self._lock:
            self.frames_processed += 1
            if self._last is not None and now > self._last:
                instant = 1.0 / (now - self._last)
                self.fps = instant if self.fps == 0 else 0.9 * self.fps + 0.1 * instant
            self._last = now

    def record_events(self, count: int) -> None:
        with self._lock:
            self.events_emitted += count

    def snapshot(self) -> tuple[float, int, float]:
        """``(uptime_s, frames_processed, fps)``."""
        with self._lock:
            return self._clock() - self._started, self.frames_processed, self.fps


class EventDispatcher:
    """Background sender with a bounded queue."""

    def __init__(self, sink: EventSink, max_queue: int = 256) -> None:
        self._sink = sink
        self._queue: queue.Queue[ViolationEvent | None] = queue.Queue(maxsize=max_queue)
        self._thread = threading.Thread(target=self._run, name="tvds-dispatch", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def submit(self, event: ViolationEvent) -> None:
        try:
            self._queue.put_nowait(event)
        except queue.Full:
            logger.warning("Dispatch queue full; spooling %s directly", event.event_id)
            self._sink.spool(event)

    def _run(self) -> None:
        while True:
            event = self._queue.get()
            if event is None:
                return
            try:
                self._sink.send_violation(event)
            except Exception:
                logger.exception("Unexpected error sending %s; spooling", event.event_id)
                self._sink.spool(event)

    def stop(self, timeout: float = 30.0) -> None:
        """Send what is queued (up to ``timeout``), spool whatever is left."""
        with contextlib.suppress(queue.Full):
            self._queue.put(None, timeout=timeout)
        self._thread.join(timeout)
        leftovers = 0
        while True:
            try:
                event = self._queue.get_nowait()
            except queue.Empty:
                break
            if event is not None:
                self._sink.spool(event)
                leftovers += 1
        if leftovers:
            logger.warning("Spooled %d unsent event(s) at shutdown", leftovers)


class HeartbeatThread(threading.Thread):
    def __init__(self, client: ApiClient, stats: PipelineStats, interval: float) -> None:
        super().__init__(name="tvds-heartbeat", daemon=True)
        self._client = client
        self._stats = stats
        self._interval = interval
        self._stop_event = threading.Event()

    def run(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.beat()
            except Exception:
                logger.exception("Heartbeat iteration failed")
            self._stop_event.wait(self._interval)

    def beat(self) -> None:
        uptime, frames, fps = self._stats.snapshot()
        queued = self._client.queue_size()
        response = self._client.send_heartbeat(heartbeat_payload(uptime, frames, fps, queued))
        if response is not None and queued:
            self._client.flush()

    def stop(self) -> None:
        self._stop_event.set()


def is_live_source(source: str) -> bool:
    return source.isdigit() or source.lower().startswith(STREAM_PREFIXES)


class VideoSource:
    """``cv2.VideoCapture`` wrapper that reconnects live streams."""

    def __init__(self, source: str, cv2: Any) -> None:
        self._cv2 = cv2
        self.source = source
        self.is_live = is_live_source(source)
        self._target: int | str = int(source) if source.isdigit() else source
        self._cap = self._open()

    def _open(self) -> Any:
        cap = self._cv2.VideoCapture(self._target)
        if self.is_live:
            cap.set(self._cv2.CAP_PROP_BUFFERSIZE, 1)  # keep latency low on streams
        if not cap.isOpened():
            cap.release()
            raise OSError(f"Could not open video source {self.source!r}")
        return cap

    @property
    def fps(self) -> float:
        fps = float(self._cap.get(self._cv2.CAP_PROP_FPS) or 0.0)
        return fps if 1.0 <= fps <= 240.0 else 25.0

    def read(self) -> np.ndarray | None:
        ok, frame = self._cap.read()
        return frame if ok else None

    def reconnect(self, stop: threading.Event, max_delay: float = 30.0) -> bool:
        """Reopen a live source with exponential backoff until it works or ``stop`` is set."""
        self._cap.release()
        delay = 1.0
        while not stop.is_set():
            logger.warning("Video source lost; reconnecting in %.0fs", delay)
            if stop.wait(delay):
                break
            try:
                self._cap = self._open()
            except OSError:
                delay = min(max_delay, delay * 2)
                continue
            logger.info("Video source reconnected")
            return True
        return False

    def release(self) -> None:
        self._cap.release()


class Pipeline:
    def __init__(
        self, settings: Settings, sink: EventSink, client: ApiClient | None = None
    ) -> None:
        self.settings = settings
        self.sink = sink
        self.client = client
        self.stats = PipelineStats()
        self._stop = threading.Event()

    def stop(self) -> None:
        self._stop.set()

    def _build_engine(self) -> Any:
        # Heavy imports live here so `simulate`/`flush`/`heartbeat` never need them.
        from tvds_edge.detection import VehicleDetector
        from tvds_edge.engine import ViolationEngine
        from tvds_edge.evidence import render_evidence
        from tvds_edge.ocr import PlateReader
        from tvds_edge.rules.helmet import load_helmet_rule
        from tvds_edge.rules.red_light import RedLightRule, parse_signal
        from tvds_edge.rules.wrong_side import WrongSideRule

        s = self.settings
        detector = VehicleDetector(s.model_path, conf=s.conf, tracker=s.tracker, device=s.device)

        wrong_side = None
        if s.lanes:
            wrong_side = WrongSideRule(
                s.lanes,
                min_frames=s.wrong_side_min_frames,
                min_displacement=s.wrong_side_min_displacement,
            )
            logger.info("Wrong-side rule enabled for lanes: %s", [lane.name for lane in s.lanes])
        else:
            logger.info("Wrong-side rule disabled (TVDS_LANES=off)")

        red_light = None
        provider = parse_signal(s.signal)
        if s.stop_line and provider:
            red_light = RedLightRule(s.stop_line, provider)
            logger.info("Red-light rule enabled (signal=%s)", s.signal)
        elif s.stop_line:
            logger.warning("TVDS_STOP_LINE is set but TVDS_SIGNAL is not; red-light rule inactive")

        reader = PlateReader(gpu=s.ocr_gpu, min_conf=s.ocr_min_conf, model_dir=s.ocr_model_dir)
        reader.warm_up()
        engine = ViolationEngine(
            s,
            wrong_side=wrong_side,
            helmet=load_helmet_rule(s),
            red_light=red_light,
            plate_reader=reader,
            render_evidence=render_evidence,
        )
        return detector, engine

    def run(self) -> PipelineStats:
        from tvds_edge._cv import import_cv2
        from tvds_edge.annotate import draw_overlay

        cv2 = import_cv2()
        s = self.settings
        detector, engine = self._build_engine()
        source = VideoSource(s.source, cv2)
        logger.info("Reading from %s (%s)", s.source, "live" if source.is_live else "file")

        dispatcher = EventDispatcher(self.sink)
        dispatcher.start()
        heartbeat: HeartbeatThread | None = None
        if self.client is not None:
            heartbeat = HeartbeatThread(self.client, self.stats, s.heartbeat_interval)
            heartbeat.start()
        self._install_signal_handlers()

        writer: Any = None
        show = s.show
        raw_index = processed = 0
        try:
            while not self._stop.is_set():
                frame = source.read()
                if frame is None:
                    if source.is_live and source.reconnect(self._stop):
                        continue
                    break
                raw_index += 1
                if (raw_index - 1) % (s.frame_skip + 1):
                    continue
                processed += 1

                detections = detector.track(frame)
                result = engine.process(frame, detections, processed)
                for event in result.events:
                    dispatcher.submit(event)
                self.stats.record_frame()
                self.stats.record_events(len(result.events))

                if not (show or s.output):
                    continue
                _, _, fps = self.stats.snapshot()
                hud = [f"fps {fps:.1f}", f"events {self.stats.events_emitted}"]
                annotated = draw_overlay(frame, result, s, hud)
                if s.output:
                    if writer is None:
                        writer = self._open_writer(cv2, s.output, source.fps, annotated)
                    writer.write(annotated)
                if show:
                    show = self._show(cv2, annotated)

                if processed % 500 == 0:
                    logger.info(
                        "Processed %d frames (%.1f fps), %d events, %d pending",
                        processed,
                        fps,
                        self.stats.events_emitted,
                        engine.pending_count,
                    )
        except KeyboardInterrupt:
            logger.info("Interrupted")
        finally:
            for event in engine.flush():
                dispatcher.submit(event)
                self.stats.record_events(1)
            source.release()
            if writer is not None:
                writer.release()
                logger.info("Annotated video written to %s", s.output)
            if s.show:
                cv2.destroyAllWindows()
            dispatcher.stop()
            if heartbeat is not None:
                heartbeat.stop()
            uptime, frames, _ = self.stats.snapshot()
            logger.info(
                "Stopped after %.0fs: %d frames processed, %d events",
                uptime,
                frames,
                self.stats.events_emitted,
            )
        return self.stats

    def _open_writer(self, cv2: Any, path: Path, source_fps: float, frame: np.ndarray) -> Any:
        path.parent.mkdir(parents=True, exist_ok=True)
        fps = source_fps / (self.settings.frame_skip + 1)
        height, width = frame.shape[:2]
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
        if not writer.isOpened():
            raise OSError(f"Could not open output video {path}")
        return writer

    def _show(self, cv2: Any, frame: np.ndarray) -> bool:
        """Show a frame; returns ``False`` if the window cannot be used."""
        try:
            cv2.imshow(WINDOW_NAME, frame)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                self.stop()
        except cv2.error as exc:
            logger.error(
                "Cannot open a preview window (%s). opencv-python-headless has no GUI; install "
                "opencv-python for --show. Continuing without preview.",
                exc,
            )
            return False
        return True

    def _install_signal_handlers(self) -> None:
        if threading.current_thread() is not threading.main_thread():
            return

        def handler(signum: int, _frame: Any) -> None:
            logger.info("Received signal %d, shutting down", signum)
            self.stop()

        signal.signal(signal.SIGTERM, handler)
