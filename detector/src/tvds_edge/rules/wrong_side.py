"""Wrong-side driving: a track moving against its lane's expected direction.

The decision uses the displacement of the track's centroid across its recorded history
(oldest to newest point), projected onto the lane's expected direction. A violation needs

* at least ``min_frames`` observations (filters out tracker flicker), and
* a displacement of at least ``min_displacement`` (normalized frame units) *against*
  the expected direction, so jitter and parked vehicles never trigger it.

The lane is the one containing the vehicle's latest centroid.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from tvds_edge.config import Lane
from tvds_edge.rules.geometry import point_in_polygon, project
from tvds_edge.tracking import Track


@dataclass(frozen=True)
class WrongSideResult:
    lane: str
    expected_direction: str
    displacement: float  # signed, along the expected direction (negative = against)
    frames: int


def lane_for_point(lanes: Sequence[Lane], point: tuple[float, float]) -> Lane | None:
    for lane in lanes:
        if point_in_polygon(point, lane.polygon):
            return lane
    return None


class WrongSideRule:
    def __init__(
        self, lanes: Sequence[Lane], *, min_frames: int = 8, min_displacement: float = 0.08
    ) -> None:
        if not lanes:
            raise ValueError("WrongSideRule needs at least one lane")
        self.lanes = tuple(lanes)
        self.min_frames = min_frames
        self.min_displacement = min_displacement

    def check(self, track: Track) -> WrongSideResult | None:
        if len(track) < self.min_frames:
            return None
        first, last = track.points[0].centroid, track.last.centroid
        lane = lane_for_point(self.lanes, last)
        if lane is None:
            return None
        along = project(last[0] - first[0], last[1] - first[1], lane.expected_direction)
        if along > -self.min_displacement:
            return None
        return WrongSideResult(
            lane=lane.name,
            expected_direction=lane.expected_direction,
            displacement=round(along, 4),
            frames=len(track),
        )
