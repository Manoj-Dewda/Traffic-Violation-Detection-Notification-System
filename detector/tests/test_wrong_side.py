from __future__ import annotations

import pytest

from tvds_edge.config import Lane, split_lanes
from tvds_edge.rules.geometry import point_in_polygon
from tvds_edge.rules.wrong_side import WrongSideRule, lane_for_point

from conftest import build_track

LANES = split_lanes(0.5, "up", "down")  # left lane goes up, right lane goes down


def vertical_path(x: float, y_start: float, y_end: float, n: int = 10) -> list[tuple[float, float]]:
    step = (y_end - y_start) / (n - 1)
    return [(x, y_start + i * step) for i in range(n)]


@pytest.fixture
def rule() -> WrongSideRule:
    return WrongSideRule(LANES, min_frames=8, min_displacement=0.08)


def test_vehicle_following_lane_direction_is_ok(rule: WrongSideRule) -> None:
    assert rule.check(build_track(vertical_path(0.25, 0.8, 0.3))) is None  # left lane, up
    assert rule.check(build_track(vertical_path(0.75, 0.2, 0.7))) is None  # right lane, down


def test_vehicle_against_lane_direction_is_flagged(rule: WrongSideRule) -> None:
    result = rule.check(build_track(vertical_path(0.25, 0.3, 0.8)))  # left lane, going down
    assert result is not None
    assert result.lane == "left"
    assert result.expected_direction == "up"
    assert result.displacement == pytest.approx(-0.5)
    assert result.frames == 10


def test_requires_minimum_frames(rule: WrongSideRule) -> None:
    assert rule.check(build_track(vertical_path(0.25, 0.3, 0.8, n=7))) is None
    assert rule.check(build_track(vertical_path(0.25, 0.3, 0.8, n=8))) is not None


def test_requires_minimum_displacement(rule: WrongSideRule) -> None:
    # Jitter / a stopped vehicle drifting slightly against the flow is not a violation.
    assert rule.check(build_track(vertical_path(0.25, 0.50, 0.55))) is None
    assert rule.check(build_track(vertical_path(0.25, 0.50, 0.60))) is not None


def test_lane_is_taken_from_latest_position(rule: WrongSideRule) -> None:
    # Moves down while ending in the right lane (expected: down) -> fine.
    path = [(0.4 + 0.02 * i, 0.3 + 0.05 * i) for i in range(10)]
    assert rule.check(build_track(path)) is None


def test_horizontal_lanes_with_polygons() -> None:
    lanes = (
        Lane("eastbound", ((0, 0), (1, 0), (1, 0.5), (0, 0.5)), "right"),
        Lane("westbound", ((0, 0.5), (1, 0.5), (1, 1), (0, 1)), "left"),
    )
    rule = WrongSideRule(lanes, min_frames=5, min_displacement=0.1)
    going_west_in_eastbound = [(0.9 - 0.1 * i, 0.25) for i in range(6)]
    result = rule.check(build_track(going_west_in_eastbound))
    assert result is not None
    assert result.lane == "eastbound"
    going_west_in_westbound = [(0.9 - 0.1 * i, 0.75) for i in range(6)]
    assert rule.check(build_track(going_west_in_westbound)) is None


def test_point_outside_all_lanes_is_ignored() -> None:
    lanes = (Lane("only", ((0.0, 0.0), (0.3, 0.0), (0.3, 1.0), (0.0, 1.0)), "up"),)
    rule = WrongSideRule(lanes, min_frames=3, min_displacement=0.05)
    assert rule.check(build_track(vertical_path(0.8, 0.2, 0.9))) is None
    assert lane_for_point(lanes, (0.8, 0.5)) is None


def test_point_in_polygon_concave_shape() -> None:
    l_shape = [(0, 0), (2, 0), (2, 1), (1, 1), (1, 2), (0, 2)]
    assert point_in_polygon((0.5, 1.5), l_shape)
    assert not point_in_polygon((1.5, 1.5), l_shape)


def test_needs_lanes() -> None:
    with pytest.raises(ValueError, match="lane"):
        WrongSideRule(())
