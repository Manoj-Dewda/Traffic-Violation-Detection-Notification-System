from __future__ import annotations

import pytest

from tvds_edge.config import ConfigError, StopLine
from tvds_edge.rules.geometry import segments_intersect
from tvds_edge.rules.red_light import (
    CycleSignal,
    RedLightRule,
    SignalState,
    StaticSignal,
    parse_signal,
)

from conftest import build_track

# Horizontal stop line across the frame at y=0.6; traffic is expected to move "up".
LINE = StopLine((0.1, 0.6), (0.9, 0.6), "up")


def crossing_track():
    return build_track([(0.5, 0.7), (0.5, 0.65), (0.5, 0.55)])


def test_crossing_on_red_is_a_violation() -> None:
    rule = RedLightRule(LINE, StaticSignal(SignalState.RED))
    result = rule.check(crossing_track(), timestamp=0.0)
    assert result is not None
    assert result.signal_state == "RED"
    assert result.crossed_at_frame == 2


@pytest.mark.parametrize("state", [SignalState.GREEN, SignalState.YELLOW, SignalState.UNKNOWN])
def test_crossing_on_other_states_is_fine(state: SignalState) -> None:
    assert RedLightRule(LINE, StaticSignal(state)).check(crossing_track(), 0.0) is None


def test_no_crossing_no_violation() -> None:
    rule = RedLightRule(LINE, StaticSignal(SignalState.RED))
    waiting = build_track([(0.5, 0.75), (0.5, 0.7), (0.5, 0.65)])  # stops before the line
    assert rule.check(waiting, 0.0) is None
    assert rule.check(build_track([(0.5, 0.7)]), 0.0) is None  # single point


def test_crossing_in_opposite_direction_is_ignored() -> None:
    rule = RedLightRule(LINE, StaticSignal(SignalState.RED))
    opposite = build_track([(0.5, 0.5), (0.5, 0.55), (0.5, 0.65)])  # moving down
    assert rule.check(opposite, 0.0) is None


def test_crossing_outside_the_line_segment_is_ignored() -> None:
    rule = RedLightRule(LINE, StaticSignal(SignalState.RED))
    beside = build_track([(0.95, 0.7), (0.95, 0.5)])
    assert rule.check(beside, 0.0) is None


def test_uses_anchor_point_not_centroid() -> None:
    rule = RedLightRule(LINE, StaticSignal(SignalState.RED))
    # Centroid crosses, but the bottom of the vehicle (anchor) is still behind the line.
    track = build_track([(0.5, 0.65), (0.5, 0.55)], anchors=[(0.5, 0.75), (0.5, 0.65)])
    assert rule.check(track, 0.0) is None


def test_cycle_signal_phases() -> None:
    signal = CycleSignal(red_s=30, green_s=25, yellow_s=5)
    assert signal(0) is SignalState.RED
    assert signal(29.9) is SignalState.RED
    assert signal(30) is SignalState.GREEN
    assert signal(56) is SignalState.YELLOW
    assert signal(60) is SignalState.RED  # wraps
    assert CycleSignal(30, 25, 5, offset_s=10)(5) is SignalState.YELLOW


def test_red_light_with_cycle_depends_on_time() -> None:
    rule = RedLightRule(LINE, CycleSignal(red_s=30, green_s=25, yellow_s=5))
    assert rule.check(crossing_track(), timestamp=10) is not None
    assert rule.check(crossing_track(), timestamp=40) is None


def test_parse_signal() -> None:
    assert parse_signal("") is None
    assert parse_signal("RED") == StaticSignal(SignalState.RED)
    assert parse_signal("cycle:red=30,green=25,yellow=5,offset=3") == CycleSignal(30, 25, 5, 3)
    for bad in ("purple", "cycle:red=30", "cycle:red=x,green=1,yellow=1", "cycle:red"):
        with pytest.raises(ConfigError):
            parse_signal(bad)


def test_segments_intersect() -> None:
    assert segments_intersect((0, 0), (1, 1), (0, 1), (1, 0))
    assert not segments_intersect((0, 0), (1, 0), (0, 1), (1, 1))
    assert segments_intersect((0, 0), (1, 0), (1, 0), (2, 5))  # touching endpoint
