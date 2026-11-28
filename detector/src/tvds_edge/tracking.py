"""Per-track history built from the tracker IDs that ``model.track(persist=True)`` assigns.

Positions are stored in normalized frame coordinates so that the rules are independent
of the camera resolution.
"""

from __future__ import annotations

from collections import Counter, deque
from collections.abc import Iterable
from dataclasses import dataclass

from tvds_edge.detection import Detection

Point = tuple[float, float]


@dataclass(frozen=True)
class TrackPoint:
    frame_index: int
    timestamp: float
    centroid: Point
    anchor: Point  # bottom-centre of the box
    confidence: float


class Track:
    """Bounded position history and class votes for one tracked vehicle."""

    def __init__(self, track_id: int, history_size: int) -> None:
        self.track_id = track_id
        self.points: deque[TrackPoint] = deque(maxlen=history_size)
        self.first_frame: int | None = None
        self.last_frame: int = -1
        self._class_votes: Counter[str] = Counter()
        self._confidence_sum = 0.0
        self._observations = 0

    def add(self, point: TrackPoint, vehicle_class: str) -> None:
        if self.first_frame is None:
            self.first_frame = point.frame_index
        self.last_frame = point.frame_index
        self.points.append(point)
        self._class_votes[vehicle_class] += 1
        self._confidence_sum += point.confidence
        self._observations += 1

    @property
    def vehicle_class(self) -> str:
        """Majority class over the track's life (the detector can flip between frames)."""
        if not self._class_votes:
            return "unknown"
        return self._class_votes.most_common(1)[0][0]

    @property
    def mean_confidence(self) -> float:
        return self._confidence_sum / self._observations if self._observations else 0.0

    @property
    def last(self) -> TrackPoint:
        return self.points[-1]

    def __len__(self) -> int:
        return len(self.points)


class TrackRegistry:
    """Keeps :class:`Track` objects alive while the tracker reports them."""

    def __init__(self, history_size: int = 60, max_missing_frames: int = 30) -> None:
        self._history_size = history_size
        self._max_missing = max_missing_frames
        self._tracks: dict[int, Track] = {}

    def update(
        self,
        detections: Iterable[Detection],
        frame_index: int,
        timestamp: float,
        width: int,
        height: int,
    ) -> dict[int, Track]:
        """Record this frame's tracked detections; returns the tracks seen in it."""
        seen: dict[int, Track] = {}
        for det in detections:
            if det.track_id is None:
                continue
            track = self._tracks.get(det.track_id)
            if track is None:
                track = self._tracks[det.track_id] = Track(det.track_id, self._history_size)
            cx, cy = det.centroid
            ax, ay = det.bottom_center
            track.add(
                TrackPoint(
                    frame_index=frame_index,
                    timestamp=timestamp,
                    centroid=(cx / width, cy / height),
                    anchor=(ax / width, ay / height),
                    confidence=det.confidence,
                ),
                det.vehicle_class,
            )
            seen[det.track_id] = track
        return seen

    def prune(self, frame_index: int) -> list[Track]:
        """Remove and return tracks not seen for more than ``max_missing_frames``."""
        stale = [t for t in self._tracks.values() if frame_index - t.last_frame > self._max_missing]
        for track in stale:
            del self._tracks[track.track_id]
        return stale

    def drain(self) -> list[Track]:
        """Remove and return every track (end of stream)."""
        tracks = list(self._tracks.values())
        self._tracks.clear()
        return tracks

    def get(self, track_id: int) -> Track | None:
        return self._tracks.get(track_id)

    def __len__(self) -> int:
        return len(self._tracks)
