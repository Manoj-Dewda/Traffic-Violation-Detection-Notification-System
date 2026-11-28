"""Licence-plate OCR (EasyOCR, imported lazily) and Indian plate normalization.

Indian plates follow ``SS DD LLL NNNN``: a 2-letter state code, a 1-2 digit district
code, an optional 0-3 letter series and a 4-digit number, e.g. ``UP32AB1234`` or
``DL3CAF0001``. OCR routinely confuses visually similar characters, so normalization
tries every valid layout for the string length and repairs characters by position:
a letter where a digit is expected (``O``->``0``, ``I``->``1``, ``S``->``5``, ``B``->``8``,
``Z``->``2``) and the reverse. The layout needing the fewest repairs wins.

As a final sanity check the first two letters must be a known state/UT code, which
rejects OCR noise that happens to fit the pattern (e.g. ``12345678`` -> ``IZ345678``).
"""

from __future__ import annotations

import logging
import re
import string
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

PLATE_PATTERN = re.compile(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$")
PLATE_ALLOWLIST = string.ascii_uppercase + string.digits
LETTER_TO_DIGIT = {"O": "0", "I": "1", "S": "5", "B": "8", "Z": "2"}
DIGIT_TO_LETTER = {digit: letter for letter, digit in LETTER_TO_DIGIT.items()}

# State / union-territory registration codes, including legacy ones still on the road.
STATE_CODES = frozenset(
    {
        "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ", "HP", "HR",
        "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP", "MZ", "NL", "OD", "OR",
        "PB", "PY", "RJ", "SK", "TG", "TN", "TR", "TS", "UA", "UK", "UP", "WB",
    }
)  # fmt: skip

# (district digits, series letters) in order of how common the layout is; used to break
# ties between layouts that need the same number of repairs.
_LAYOUTS: tuple[tuple[int, int], ...] = (
    (2, 2),
    (2, 1),
    (2, 3),
    (1, 2),
    (1, 3),
    (1, 1),
    (2, 0),
    (1, 0),
)


def clean_text(text: str) -> str:
    """Uppercase and strip everything that is not ASCII alphanumeric."""
    return "".join(ch for ch in text.upper() if ch in PLATE_ALLOWLIST)


def _layouts_for_length(length: int) -> Iterator[str]:
    for district, series in _LAYOUTS:
        if 2 + district + series + 4 == length:
            yield "L" * 2 + "D" * district + "L" * series + "D" * 4


def _coerce(text: str, layout: str) -> tuple[str, int] | None:
    out: list[str] = []
    repairs = 0
    for ch, kind in zip(text, layout, strict=True):
        if kind == "L":
            if ch.isalpha():
                out.append(ch)
            elif ch in DIGIT_TO_LETTER:
                out.append(DIGIT_TO_LETTER[ch])
                repairs += 1
            else:
                return None
        elif ch.isdigit():
            out.append(ch)
        elif ch in LETTER_TO_DIGIT:
            out.append(LETTER_TO_DIGIT[ch])
            repairs += 1
        else:
            return None
    return "".join(out), repairs


def normalize_plate(text: str) -> str | None:
    """Return a valid normalized Indian plate for ``text``, or ``None`` if impossible."""
    cleaned = clean_text(text)
    if PLATE_PATTERN.fullmatch(cleaned) and cleaned[:2] in STATE_CODES:
        return cleaned
    best: tuple[str, int] | None = None
    for layout in _layouts_for_length(len(cleaned)):
        candidate = _coerce(cleaned, layout)
        if candidate is None or candidate[0][:2] not in STATE_CODES:
            continue
        if best is None or candidate[1] < best[1]:
            best = candidate
    return best[0] if best else None


@dataclass(frozen=True)
class PlateReading:
    plate: str
    confidence: float
    votes: int


class PlateVoter:
    """Accumulates OCR readings of one vehicle across frames and picks the best plate.

    Each reading votes with its confidence; the plate with the highest total wins, so a
    plate read consistently beats a single lucky high-confidence misread.
    """

    def __init__(self) -> None:
        self._readings: dict[str, list[float]] = {}

    def add(self, plate: str, confidence: float) -> None:
        self._readings.setdefault(plate, []).append(confidence)

    def best(self) -> PlateReading | None:
        if not self._readings:
            return None
        plate, confs = max(self._readings.items(), key=lambda item: (sum(item[1]), len(item[1])))
        return PlateReading(plate, round(sum(confs) / len(confs), 4), len(confs))

    def is_ready(self, min_votes: int, instant_conf: float = 0.9) -> bool:
        """Enough agreeing reads, or one very confident read."""
        best = self.best()
        if best is None:
            return False
        return best.votes >= min_votes or best.confidence >= instant_conf

    def __len__(self) -> int:
        return sum(len(v) for v in self._readings.values())


@dataclass(frozen=True)
class _Fragment:
    text: str
    confidence: float
    x: float
    top: float
    bottom: float


def _reading_order(fragments: list[_Fragment]) -> list[_Fragment]:
    """Group fragments into lines (vertical overlap) and sort left-to-right within each."""
    lines: list[list[_Fragment]] = []
    for frag in sorted(fragments, key=lambda f: f.top):
        centre = (frag.top + frag.bottom) / 2
        if lines and lines[-1][0].top <= centre <= lines[-1][0].bottom:
            lines[-1].append(frag)
        else:
            lines.append([frag])
    return [frag for line in lines for frag in sorted(line, key=lambda f: f.x)]


def best_plate_from_ocr(
    results: Sequence[tuple[Any, str, float]], min_conf: float = 0.3
) -> tuple[str, float] | None:
    """Pick the best plate from raw EasyOCR ``(bbox, text, conf)`` results.

    Two-row plates (``UP32`` over ``AB1234``) come back as separate fragments, so runs of
    up to three consecutive fragments in reading order are also tried; a combined
    candidate gets the lowest confidence of its parts.
    """
    fragments: list[_Fragment] = []
    for bbox, text, conf in results:
        cleaned = clean_text(text)
        if not cleaned:
            continue
        xs = [float(p[0]) for p in bbox]
        ys = [float(p[1]) for p in bbox]
        fragments.append(_Fragment(cleaned, float(conf), min(xs), min(ys), max(ys)))
    ordered = _reading_order(fragments)

    best: tuple[str, float] | None = None
    for size in (1, 2, 3):
        for start in range(len(ordered) - size + 1):
            run = ordered[start : start + size]
            plate = normalize_plate("".join(f.text for f in run))
            conf = min(f.confidence for f in run)
            if plate is None or conf < min_conf:
                continue
            if best is None or (conf, len(plate)) > (best[1], len(best[0])):
                best = (plate, round(conf, 4))
    return best


def preprocess_plate_image(image: np.ndarray, min_height: int = 200) -> np.ndarray:
    """Grayscale, upscale small crops (up to 3x) and boost local contrast with CLAHE."""
    from tvds_edge._cv import import_cv2

    cv2 = import_cv2()
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    height = gray.shape[0]
    if 0 < height < min_height:
        scale = min(3.0, min_height / height)
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)


class PlateReader:
    """EasyOCR-backed plate reader. The model is loaded on first use (or ``warm_up``)."""

    def __init__(
        self,
        *,
        languages: Sequence[str] = ("en",),
        gpu: bool = False,
        min_conf: float = 0.3,
        model_dir: Path | None = None,
    ) -> None:
        self._languages = list(languages)
        self._gpu = gpu
        self._min_conf = min_conf
        self._model_dir = model_dir
        self._reader: Any = None

    def warm_up(self) -> None:
        """Load the OCR model now (fails fast if easyocr is missing)."""
        self._get_reader()

    def _get_reader(self) -> Any:
        if self._reader is None:
            try:
                import easyocr
            except ImportError as exc:  # pragma: no cover - depends on the environment
                raise RuntimeError(
                    "easyocr is not installed; `tvds-edge run` needs the vision dependencies "
                    "(pip install -r requirements.txt)"
                ) from exc
            kwargs: dict[str, Any] = {}
            if self._model_dir is not None:
                kwargs["model_storage_directory"] = str(self._model_dir)
            logger.info("Loading EasyOCR (gpu=%s)", self._gpu)
            self._reader = easyocr.Reader(self._languages, gpu=self._gpu, verbose=False, **kwargs)
        return self._reader

    def read(self, image: np.ndarray) -> tuple[str, float] | None:
        """OCR a vehicle/plate crop. Returns ``(plate, confidence)`` or ``None``."""
        if image is None or image.size == 0:
            return None
        reader = self._get_reader()
        try:
            processed = preprocess_plate_image(image)
            results = reader.readtext(
                processed, allowlist=PLATE_ALLOWLIST, detail=1, paragraph=False
            )
        except Exception as exc:  # OCR failures must never stop the pipeline
            logger.warning("OCR failed: %s", exc)
            return None
        return best_plate_from_ocr(results, self._min_conf)
