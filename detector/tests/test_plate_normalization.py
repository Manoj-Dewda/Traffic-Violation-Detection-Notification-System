from __future__ import annotations

import pytest

from tvds_edge.ocr import PlateVoter, best_plate_from_ocr, clean_text, normalize_plate


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("UP32AB1234", "UP32AB1234"),
        ("up32ab1234", "UP32AB1234"),
        ("MH 12 AB 1234", "MH12AB1234"),
        ("DL-3C-AF-0001", "DL3CAF0001"),
        ("KA05M1234", "KA05M1234"),
        ("HR261234", "HR261234"),  # no series letters
        # positional confusion fixes
        ("MHI2AB1234", "MH12AB1234"),  # I -> 1 in the district code
        ("MH12ABO234", "MH12AB0234"),  # O -> 0 in the number
        ("TN22DS1O3S", "TN22DS1035"),  # O -> 0, S -> 5
        ("UP32AB12B4", "UP32AB1284"),  # B -> 8
        ("UP32ABZ234", "UP32AB2234"),  # Z -> 2
        ("8R01AB1234", "BR01AB1234"),  # 8 -> B in the state code
        ("5K01AB1234", "SK01AB1234"),  # 5 -> S in the state code
    ],
)
def test_normalizes_valid_and_repairable_plates(raw: str, expected: str) -> None:
    assert normalize_plate(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "HELLO",
        "12345678",
        "ZZ32AB1234",
        "AB12",
        "UP32ABCD1234",
        "UP32AB12345678",
        "XX##",
        "UP32AB12X4",
    ],
)
def test_rejects_unrepairable_text(raw: str) -> None:
    assert normalize_plate(raw) is None


def test_clean_text_strips_non_alnum_and_uppercases() -> None:
    assert clean_text(" up-32 ab.1234\n") == "UP32AB1234"


def test_voter_prefers_consistent_reading_over_single_confident_misread() -> None:
    voter = PlateVoter()
    voter.add("UP32AB1234", 0.6)
    voter.add("UP32AB1234", 0.65)
    voter.add("UP32AB1284", 0.95)
    best = voter.best()
    assert best is not None
    assert best.plate == "UP32AB1234"
    assert best.votes == 2
    assert best.confidence == pytest.approx(0.625)


def test_voter_readiness() -> None:
    voter = PlateVoter()
    assert not voter.is_ready(2)
    voter.add("UP32AB1234", 0.5)
    assert not voter.is_ready(2)
    voter.add("UP32AB1234", 0.5)
    assert voter.is_ready(2)
    instant = PlateVoter()
    instant.add("UP32AB1234", 0.95)
    assert instant.is_ready(3)


def _box(x: float, y: float, w: float = 80, h: float = 30) -> list[list[float]]:
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]


def test_best_plate_joins_two_line_plates_in_reading_order() -> None:
    results = [
        (_box(10, 60), "AB1234", 0.88),  # bottom row
        (_box(20, 20), "UP32", 0.91),  # top row
    ]
    assert best_plate_from_ocr(results) == ("UP32AB1234", 0.88)


def test_best_plate_ignores_noise_and_low_confidence() -> None:
    results = [
        (_box(0, 0), "TATA", 0.99),
        (_box(0, 100), "UP32AB1234", 0.2),  # below min_conf
        (_box(0, 200), "UP 32 CD 5678", 0.7),
    ]
    assert best_plate_from_ocr(results, min_conf=0.3) == ("UP32CD5678", 0.7)
    assert best_plate_from_ocr([(_box(0, 0), "STOP", 0.99)]) is None
