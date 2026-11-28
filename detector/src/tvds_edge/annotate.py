"""Frame annotation for the preview window and the output video (OpenCV, lazy)."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from tvds_edge._cv import import_cv2
from tvds_edge.config import Settings
from tvds_edge.engine import FrameResult
from tvds_edge.rules.red_light import SignalState

GREEN = (0, 200, 0)
RED = (0, 0, 255)
GREY = (160, 160, 160)
CYAN = (255, 255, 0)
YELLOW = (0, 220, 255)
ARROWS = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}
SIGNAL_COLORS = {
    SignalState.RED: RED,
    SignalState.GREEN: GREEN,
    SignalState.YELLOW: YELLOW,
    SignalState.UNKNOWN: GREY,
}


def draw_overlay(
    frame: np.ndarray, result: FrameResult, settings: Settings, hud: Sequence[str] = ()
) -> np.ndarray:
    cv2 = import_cv2()
    font = cv2.FONT_HERSHEY_SIMPLEX
    out = frame.copy()
    height, width = out.shape[:2]

    def px(point: tuple[float, float]) -> tuple[int, int]:
        return int(point[0] * width), int(point[1] * height)

    for lane in settings.lanes:
        pts = np.array([px(p) for p in lane.polygon], dtype=np.int32)
        cv2.polylines(out, [pts], isClosed=True, color=CYAN, thickness=1)
        cx, cy = (int(v) for v in pts.mean(axis=0))
        dx, dy = ARROWS[lane.expected_direction]
        cv2.arrowedLine(out, (cx, cy), (cx + dx * 40, cy + dy * 40), CYAN, 2, tipLength=0.4)
        cv2.putText(out, lane.name, (cx + 8, cy), font, 0.5, CYAN, 1)

    if settings.stop_line is not None:
        color = SIGNAL_COLORS.get(result.signal_state or SignalState.UNKNOWN, GREY)
        cv2.line(out, px(settings.stop_line.start), px(settings.stop_line.end), color, 3)

    for status in result.statuses:
        det = status.detection
        x1, y1, x2, y2 = det.bbox
        if det.track_id is None:
            color, label = GREY, det.vehicle_class
        else:
            color = RED if status.violations else GREEN
            parts = [f"#{det.track_id}", det.vehicle_class]
            if status.plate:
                parts.append(status.plate)
            parts.extend(v.value for v in status.violations)
            label = " ".join(parts)
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
        (text_w, text_h), _ = cv2.getTextSize(label, font, 0.5, 1)
        top = max(0, y1 - text_h - 8)
        cv2.rectangle(out, (x1, top), (x1 + text_w + 6, top + text_h + 8), color, -1)
        cv2.putText(out, label, (x1 + 3, top + text_h + 3), font, 0.5, (255, 255, 255), 1)

    lines = list(hud)
    if result.signal_state is not None:
        lines.append(f"signal: {result.signal_state.value}")
    for i, line in enumerate(lines):
        y = 22 + i * 22
        cv2.putText(out, line, (10, y), font, 0.6, (0, 0, 0), 3)
        cv2.putText(out, line, (10, y), font, 0.6, (255, 255, 255), 1)
    return out
