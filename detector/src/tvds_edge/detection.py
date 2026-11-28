"""YOLOv8 vehicle detection + ByteTrack tracking (``ultralytics`` is imported lazily)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

# COCO class ids used by the stock YOLOv8 weights.
VEHICLE_CLASSES: dict[int, str] = {2: "car", 3: "motorcycle", 5: "bus", 7: "truck"}

BBox = tuple[int, int, int, int]


@dataclass(frozen=True)
class Detection:
    """One vehicle in one frame. ``track_id`` is ``None`` until the tracker confirms it."""

    bbox: BBox
    class_id: int
    confidence: float
    track_id: int | None = None

    @property
    def vehicle_class(self) -> str:
        return VEHICLE_CLASSES.get(self.class_id, "unknown")

    @property
    def centroid(self) -> tuple[float, float]:
        x1, y1, x2, y2 = self.bbox
        return ((x1 + x2) / 2.0, (y1 + y2) / 2.0)

    @property
    def bottom_center(self) -> tuple[float, float]:
        """Ground contact point; the right anchor for stop-line crossing."""
        x1, _, x2, y2 = self.bbox
        return ((x1 + x2) / 2.0, float(y2))


def import_yolo() -> Any:
    """Import ``ultralytics.YOLO`` with an actionable error message."""
    try:
        from ultralytics import YOLO
    except ImportError as exc:  # pragma: no cover - depends on the environment
        raise RuntimeError(
            "ultralytics is not installed; `tvds-edge run` needs the vision dependencies "
            "(pip install -r requirements.txt)"
        ) from exc
    return YOLO


def _to_numpy(value: Any) -> np.ndarray:
    if hasattr(value, "cpu"):
        value = value.cpu()
    if hasattr(value, "numpy"):
        value = value.numpy()
    return np.asarray(value)


def parse_boxes(boxes: Any) -> list[Detection]:
    """Convert an ultralytics ``Boxes`` object into :class:`Detection` objects.

    Non-vehicle classes are dropped. Works with torch tensors or plain arrays, which keeps
    it testable without torch.
    """
    if boxes is None or len(boxes) == 0:
        return []
    xyxy = _to_numpy(boxes.xyxy)
    confs = _to_numpy(boxes.conf)
    classes = _to_numpy(boxes.cls)
    raw_ids = getattr(boxes, "id", None)
    ids = _to_numpy(raw_ids) if raw_ids is not None else None

    detections: list[Detection] = []
    for i in range(len(xyxy)):
        class_id = int(classes[i])
        if class_id not in VEHICLE_CLASSES:
            continue
        x1, y1, x2, y2 = (round(float(v)) for v in xyxy[i])
        track_id = int(ids[i]) if ids is not None else None
        detections.append(Detection((x1, y1, x2, y2), class_id, float(confs[i]), track_id))
    return detections


class VehicleDetector:
    """Runs YOLOv8 with ByteTrack and returns tracked vehicle detections."""

    def __init__(
        self,
        model_path: str,
        *,
        conf: float,
        tracker: str = "bytetrack.yaml",
        device: str | None = None,
    ) -> None:
        yolo_cls = import_yolo()
        logger.info("Loading vehicle model %s (tracker=%s)", model_path, tracker)
        self._model = yolo_cls(model_path)
        self._conf = conf
        self._tracker = tracker
        self._device = device

    def track(self, frame: np.ndarray) -> list[Detection]:
        results = self._model.track(
            frame,
            persist=True,
            tracker=self._tracker,
            conf=self._conf,
            classes=sorted(VEHICLE_CLASSES),
            device=self._device,
            verbose=False,
        )
        if not results:
            return []
        return parse_boxes(results[0].boxes)
