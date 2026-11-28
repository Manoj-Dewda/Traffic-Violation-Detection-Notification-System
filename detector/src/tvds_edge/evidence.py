"""Evidence image rendering and size-bounded JPEG encoding (OpenCV, imported lazily)."""

from __future__ import annotations

from datetime import datetime

import numpy as np

from tvds_edge._cv import import_cv2
from tvds_edge.detection import Detection
from tvds_edge.events import MAX_IMAGE_BYTES

# Keep a safety margin below the API's 4 MB limit for multipart overhead.
TARGET_MAX_BYTES = MAX_IMAGE_BYTES - 64 * 1024


def encode_jpeg(
    image: np.ndarray,
    *,
    max_bytes: int = TARGET_MAX_BYTES,
    max_width: int = 1600,
    qualities: tuple[int, ...] = (90, 80, 70, 60, 50, 40),
) -> bytes:
    """Encode ``image`` as JPEG, lowering quality and then resolution until it fits."""
    cv2 = import_cv2()
    if image.shape[1] > max_width:
        scale = max_width / image.shape[1]
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    while True:
        for quality in qualities:
            ok, buffer = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
            if not ok:
                raise RuntimeError("JPEG encoding failed")
            if len(buffer) <= max_bytes:
                return buffer.tobytes()
        if image.shape[1] < 64:
            raise RuntimeError("cannot compress evidence image under the size limit")
        image = cv2.resize(image, None, fx=0.75, fy=0.75, interpolation=cv2.INTER_AREA)


def render_evidence(frame: np.ndarray, detection: Detection, label: str) -> bytes:
    """Full frame with the offending vehicle boxed and a caption, as JPEG bytes.

    The full frame (rather than a tight crop) is kept because context matters for
    wrong-side and red-light violations.
    """
    cv2 = import_cv2()
    image = frame.copy()
    x1, y1, x2, y2 = detection.bbox
    cv2.rectangle(image, (x1, y1), (x2, y2), (0, 0, 255), 3)
    caption = f"{label}  {datetime.now().astimezone():%Y-%m-%d %H:%M:%S %Z}"
    (text_w, text_h), _ = cv2.getTextSize(caption, cv2.FONT_HERSHEY_SIMPLEX, 0.7, 2)
    cv2.rectangle(image, (0, 0), (text_w + 20, text_h + 20), (0, 0, 0), -1)
    cv2.putText(
        image, caption, (10, text_h + 10), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2
    )
    return encode_jpeg(image)


def crop(frame: np.ndarray, bbox: tuple[int, int, int, int], pad: float = 0.05) -> np.ndarray:
    """Crop ``bbox`` from ``frame`` with a little padding, clamped to the frame."""
    height, width = frame.shape[:2]
    x1, y1, x2, y2 = bbox
    px, py = int((x2 - x1) * pad), int((y2 - y1) * pad)
    return frame[max(0, y1 - py) : min(height, y2 + py), max(0, x1 - px) : min(width, x2 + px)]
