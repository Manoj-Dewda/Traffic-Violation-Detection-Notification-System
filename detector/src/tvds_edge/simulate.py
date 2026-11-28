"""Synthetic violations for demoing the platform without a GPU, models or video.

Needs only ``requests``. The evidence image is drawn with OpenCV if installed, else with
Pillow, else the events are sent without an image. Every simulated event carries
``"simulated": true`` in its metadata and the image is stamped "SIMULATED" so it can
never be mistaken for real evidence.
"""

from __future__ import annotations

import io
import logging
import random
import string
import time
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from tvds_edge import __version__
from tvds_edge.client import ApiClient, SendResult
from tvds_edge.events import ViolationEvent, ViolationType

logger = logging.getLogger(__name__)

# Indian series letters skip I and O to avoid confusion with 1 and 0.
SERIES_LETTERS = "".join(c for c in string.ascii_uppercase if c not in "IO")
DISTRICTS = ["UP32"] * 8 + ["UP14", "UP16", "UP65", "UP78"]  # mostly Lucknow (UP32)

TYPE_WEIGHTS: dict[ViolationType, int] = {
    ViolationType.NO_HELMET: 30,
    ViolationType.WRONG_SIDE: 20,
    ViolationType.RED_LIGHT: 20,
    ViolationType.OVERSPEEDING: 12,
    ViolationType.TRIPLE_RIDING: 10,
    ViolationType.NO_SEATBELT: 8,
}
CLASS_FOR_TYPE: dict[ViolationType, list[str]] = {
    ViolationType.NO_HELMET: ["motorcycle"],
    ViolationType.TRIPLE_RIDING: ["motorcycle"],
    ViolationType.NO_SEATBELT: ["car"],
}
DEFAULT_CLASSES = ["car"] * 4 + ["motorcycle"] * 4 + ["bus", "truck"]


def random_plate(rng: random.Random) -> str:
    """A random UP-series plate such as ``UP32KX4821``."""
    series = "".join(rng.choices(SERIES_LETTERS, k=rng.choice((1, 2, 2, 2))))
    return f"{rng.choice(DISTRICTS)}{series}{rng.randint(1, 9999):04d}"


def make_event(rng: random.Random, now: datetime, spread_minutes: float = 60.0) -> ViolationEvent:
    vtype = rng.choices(list(TYPE_WEIGHTS), weights=list(TYPE_WEIGHTS.values()))[0]
    vehicle_class = rng.choice(CLASS_FOR_TYPE.get(vtype, DEFAULT_CLASSES))
    detected_at = now - timedelta(seconds=rng.uniform(0, spread_minutes * 60))
    x1, y1 = rng.randint(200, 800), rng.randint(250, 400)
    bbox = [x1, y1, x1 + rng.randint(160, 320), y1 + rng.randint(140, 260)]
    confidence = round(rng.uniform(0.55, 0.99), 4)
    # Reported confidence is min(detection, OCR), so OCR confidence is never below it.
    ocr_conf = round(rng.uniform(confidence, 0.99), 4)
    return ViolationEvent(
        plate_number=random_plate(rng),
        violation_type=vtype,
        confidence=confidence,
        detected_at=detected_at,
        vehicle_class=vehicle_class,
        metadata={
            "simulated": True,
            "track_id": rng.randint(1, 5000),
            "bbox": bbox,
            "ocr_confidence": ocr_conf,
            "detector_version": __version__,
        },
    )


def render_evidence(event: ViolationEvent) -> bytes | None:
    """Draw a simple synthetic evidence frame, or ``None`` if no imaging library exists."""
    for renderer in (_render_cv2, _render_pillow):
        try:
            return renderer(event)
        except ImportError:
            continue
    return None


def _caption(event: ViolationEvent) -> tuple[str, str]:
    stamp = event.detected_at.astimezone().strftime("%Y-%m-%d %H:%M:%S %Z")
    return (
        f"SIMULATED  {event.violation_type.value}",
        f"{stamp}  conf {event.confidence:.2f}  {event.vehicle_class}",
    )


def _render_cv2(event: ViolationEvent) -> bytes:
    import cv2
    import numpy as np

    img = np.full((720, 1280, 3), (70, 70, 70), dtype=np.uint8)
    cv2.rectangle(img, (0, 0), (1280, 220), (150, 120, 90), -1)  # sky / buildings
    for x in range(60, 1280, 200):
        cv2.rectangle(img, (x, 440), (x + 100, 452), (230, 230, 230), -1)  # lane markings
    x1, y1, x2, y2 = event.metadata["bbox"]
    cv2.rectangle(img, (x1, y1), (x2, y2), (40, 90, 160), -1)  # vehicle body
    cv2.rectangle(img, (x1, y1), (x2, y2), (0, 0, 255), 4)  # violation box
    px, py = (x1 + x2) // 2 - 95, y2 - 50
    cv2.rectangle(img, (px, py), (px + 190, py + 40), (255, 255, 255), -1)
    cv2.putText(
        img, event.plate_number, (px + 8, py + 29), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 2
    )
    title, subtitle = _caption(event)
    cv2.rectangle(img, (0, 0), (1280, 80), (0, 0, 0), -1)
    cv2.putText(img, title, (20, 35), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 255), 2)
    cv2.putText(img, subtitle, (20, 68), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 1)
    ok, buffer = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        raise RuntimeError("JPEG encoding failed")
    return buffer.tobytes()


def _render_pillow(event: ViolationEvent) -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (1280, 720), (70, 70, 70))
    draw = ImageDraw.Draw(img)

    def font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
        try:
            return ImageFont.load_default(size=size)
        except TypeError:  # Pillow < 10.1 has no sized default font
            return ImageFont.load_default()

    draw.rectangle((0, 0, 1280, 220), fill=(90, 120, 150))
    for x in range(60, 1280, 200):
        draw.rectangle((x, 440, x + 100, 452), fill=(230, 230, 230))
    x1, y1, x2, y2 = event.metadata["bbox"]
    draw.rectangle((x1, y1, x2, y2), fill=(160, 90, 40), outline=(255, 0, 0), width=4)
    px, py = (x1 + x2) // 2 - 95, y2 - 50
    draw.rectangle((px, py, px + 190, py + 40), fill=(255, 255, 255))
    draw.text((px + 10, py + 8), event.plate_number, fill=(0, 0, 0), font=font(24))
    title, subtitle = _caption(event)
    draw.rectangle((0, 0, 1280, 80), fill=(0, 0, 0))
    draw.text((20, 10), title, fill=(255, 0, 0), font=font(30))
    draw.text((20, 50), subtitle, fill=(255, 255, 255), font=font(20))
    buffer = io.BytesIO()
    img.save(buffer, format="JPEG", quality=85)
    return buffer.getvalue()


def run_simulation(
    client: ApiClient,
    *,
    count: int,
    interval: float = 0.0,
    with_images: bool = True,
    rng: random.Random | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> list[SendResult]:
    """Post ``count`` synthetic violations, ``interval`` seconds apart.

    With ``interval == 0`` the timestamps are spread over the last hour (instant
    backfill); otherwise each event is stamped with the time it is sent (live demo).
    """
    rng = rng or random.Random()
    results: list[SendResult] = []
    for i in range(count):
        now = datetime.now(timezone.utc)
        event = make_event(rng, now, spread_minutes=60.0 if interval == 0 else 0.0)
        if with_images:
            event.image = render_evidence(event)
        result = client.send_violation(event)
        logger.info(
            "[%d/%d] %s %s -> %s",
            i + 1,
            count,
            event.violation_type.value,
            event.plate_number,
            result.outcome.value,
        )
        results.append(result)
        if interval > 0 and i < count - 1:
            sleep(interval)
    return results
