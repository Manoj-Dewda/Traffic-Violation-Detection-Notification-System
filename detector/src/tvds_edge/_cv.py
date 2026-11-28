"""Lazy OpenCV import with an actionable error message."""

from __future__ import annotations

from typing import Any


def import_cv2() -> Any:
    try:
        import cv2
    except ImportError as exc:  # pragma: no cover - depends on the environment
        raise RuntimeError(
            "OpenCV is not installed; install opencv-python-headless "
            "(or opencv-python if you need --show)"
        ) from exc
    return cv2


def has_cv2() -> bool:
    try:
        import cv2  # noqa: F401
    except ImportError:
        return False
    return True
