"""No-helmet detection for motorcycle riders.

This rule needs a model actually trained to detect helmets (for example a YOLOv8 model
fine-tuned on a helmet dataset with classes such as ``helmet`` / ``no_helmet``). The
stock COCO weights have no helmet class, so without ``HELMET_MODEL_PATH`` the rule is
disabled and no ``NO_HELMET`` events are produced: it is never approximated.

To limit false positives the "no helmet" class must be seen on ``min_frames`` separate
frames of the same track before the rule fires.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from tvds_edge.config import ConfigError, Settings
from tvds_edge.detection import BBox

logger = logging.getLogger(__name__)

# A classifier takes an image crop and returns ``(class_name, confidence)`` predictions.
HelmetClassifier = Callable[[np.ndarray], Sequence[tuple[str, float]]]


def normalize_class_name(name: str) -> str:
    """``"Without Helmet"`` / ``"no-helmet"`` -> ``"without_helmet"`` / ``"no_helmet"``."""
    return "_".join(name.strip().lower().replace("-", " ").split())


@dataclass(frozen=True)
class HelmetResult:
    confidence: float
    frames: int


class HelmetRule:
    def __init__(
        self,
        classifier: HelmetClassifier,
        *,
        violation_classes: Iterable[str] = ("no_helmet",),
        min_conf: float = 0.5,
        min_frames: int = 3,
    ) -> None:
        self._classify = classifier
        self._violation_classes = {normalize_class_name(c) for c in violation_classes}
        self._min_conf = min_conf
        self._min_frames = min_frames
        self._hits: dict[int, list[float]] = {}

    def check(self, track_id: int, rider_image: np.ndarray) -> HelmetResult | None:
        """Classify one rider crop; returns a result once enough frames agree."""
        if rider_image.size == 0:
            return None
        scores = [
            conf
            for name, conf in self._classify(rider_image)
            if normalize_class_name(name) in self._violation_classes and conf >= self._min_conf
        ]
        if not scores:
            return None
        hits = self._hits.setdefault(track_id, [])
        hits.append(max(scores))
        if len(hits) < self._min_frames:
            return None
        return HelmetResult(confidence=round(sum(hits) / len(hits), 4), frames=len(hits))

    def forget(self, track_id: int) -> None:
        self._hits.pop(track_id, None)


def rider_crop(frame: np.ndarray, bbox: BBox, expand_up: float = 0.6) -> np.ndarray:
    """Crop a motorcycle box extended upwards so the riders' heads are included."""
    height, width = frame.shape[:2]
    x1, y1, x2, y2 = bbox
    extra = int((y2 - y1) * expand_up)
    x1, x2 = max(0, x1), min(width, x2)
    y1, y2 = max(0, y1 - extra), min(height, y2)
    return frame[y1:y2, x1:x2]


def load_helmet_rule(settings: Settings) -> HelmetRule | None:
    """Build the helmet rule from settings, or return ``None`` (with a warning) if disabled."""
    path = settings.helmet_model_path
    if path is None:
        logger.warning(
            "Helmet detection is DISABLED: HELMET_MODEL_PATH is not set. The COCO vehicle "
            "model has no helmet class, so NO_HELMET violations will not be reported. "
            "Point TVDS_HELMET_MODEL_PATH at a trained helmet model to enable it."
        )
        return None
    path = Path(path)
    if not path.is_file():
        raise ConfigError(f"HELMET_MODEL_PATH does not exist: {path}")

    from tvds_edge.detection import import_yolo

    model = import_yolo()(str(path))
    names: dict[int, str] = dict(model.names)
    wanted = {normalize_class_name(c) for c in settings.helmet_violation_classes}
    available = {normalize_class_name(n) for n in names.values()}
    if not wanted & available:
        raise ConfigError(
            f"Helmet model {path} has classes {sorted(names.values())} but none of "
            f"TVDS_HELMET_VIOLATION_CLASSES={sorted(wanted)}"
        )

    def classify(image: np.ndarray) -> list[tuple[str, float]]:
        result = model.predict(image, conf=settings.helmet_conf, verbose=False)[0]
        if result.boxes is None or len(result.boxes) == 0:
            return []
        classes = result.boxes.cls.cpu().numpy().astype(int)
        confs = result.boxes.conf.cpu().numpy()
        return [(names[int(c)], float(p)) for c, p in zip(classes, confs, strict=True)]

    logger.info("Helmet detection enabled with %s (classes: %s)", path, sorted(names.values()))
    return HelmetRule(
        classify,
        violation_classes=settings.helmet_violation_classes,
        min_conf=settings.helmet_conf,
        min_frames=settings.helmet_min_frames,
    )
