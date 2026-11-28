"""Red-light jumping: a vehicle crossing the stop line while the signal is RED.

The signal state comes from a *provider*: any callable ``(unix_timestamp) -> SignalState``.
Two providers are built in and selectable via ``TVDS_SIGNAL``:

* ``red`` / ``green`` / ``yellow``: a static state (useful for testing a camera view);
* ``cycle:red=30,green=25,yellow=5[,offset=0]``: a fixed-time signal plan, phase order
  RED -> GREEN -> YELLOW, aligned to ``(timestamp - offset) % cycle_length``.

Integrations with a real signal controller can pass their own provider to
:class:`RedLightRule`.

A crossing is detected when the segment between the vehicle's previous and current
bottom-centre points intersects the stop line and the movement points in the configured
``direction`` (vehicles crossing the other way are ignored).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum

from tvds_edge.config import ConfigError, StopLine
from tvds_edge.rules.geometry import project, segments_intersect
from tvds_edge.tracking import Track


class SignalState(str, Enum):
    RED = "RED"
    YELLOW = "YELLOW"
    GREEN = "GREEN"
    UNKNOWN = "UNKNOWN"


SignalProvider = Callable[[float], SignalState]


@dataclass(frozen=True)
class StaticSignal:
    state: SignalState

    def __call__(self, timestamp: float) -> SignalState:
        return self.state


@dataclass(frozen=True)
class CycleSignal:
    red_s: float
    green_s: float
    yellow_s: float
    offset_s: float = 0.0

    def __post_init__(self) -> None:
        if min(self.red_s, self.green_s, self.yellow_s) < 0 or self.cycle_s <= 0:
            raise ConfigError("signal phase durations must be >= 0 with a positive total")

    @property
    def cycle_s(self) -> float:
        return self.red_s + self.green_s + self.yellow_s

    def __call__(self, timestamp: float) -> SignalState:
        t = (timestamp - self.offset_s) % self.cycle_s
        if t < self.red_s:
            return SignalState.RED
        if t < self.red_s + self.green_s:
            return SignalState.GREEN
        return SignalState.YELLOW


def parse_signal(spec: str) -> SignalProvider | None:
    """Parse a ``TVDS_SIGNAL`` value. Empty means "no signal information"."""
    text = spec.strip().lower()
    if not text:
        return None
    if text in {"red", "green", "yellow", "unknown"}:
        return StaticSignal(SignalState(text.upper()))
    if text.startswith("cycle:"):
        values: dict[str, float] = {}
        for part in text[len("cycle:") :].split(","):
            key, sep, raw = part.partition("=")
            if not sep:
                raise ConfigError(f"invalid signal cycle part {part!r}; expected key=seconds")
            try:
                values[key.strip()] = float(raw)
            except ValueError as exc:
                raise ConfigError(f"invalid number in signal cycle: {part!r}") from exc
        unknown = set(values) - {"red", "green", "yellow", "offset"}
        missing = {"red", "green", "yellow"} - set(values)
        if unknown or missing:
            raise ConfigError(
                "signal cycle needs red=, green=, yellow= (and optional offset=); "
                f"got {sorted(values)}"
            )
        return CycleSignal(
            values["red"], values["green"], values["yellow"], values.get("offset", 0.0)
        )
    raise ConfigError(f"invalid signal spec {spec!r}; use red|green|yellow or cycle:...")


@dataclass(frozen=True)
class RedLightResult:
    signal_state: str
    crossed_at_frame: int


class RedLightRule:
    def __init__(self, stop_line: StopLine, signal: SignalProvider) -> None:
        self.stop_line = stop_line
        self._signal = signal

    def signal_state(self, timestamp: float) -> SignalState:
        return self._signal(timestamp)

    def crossed(self, track: Track) -> bool:
        """True if the last movement of ``track`` crossed the stop line in the right direction."""
        if len(track) < 2:
            return False
        prev, cur = track.points[-2].anchor, track.points[-1].anchor
        if not segments_intersect(prev, cur, self.stop_line.start, self.stop_line.end):
            return False
        return project(cur[0] - prev[0], cur[1] - prev[1], self.stop_line.direction) > 0

    def check(self, track: Track, timestamp: float) -> RedLightResult | None:
        if not self.crossed(track):
            return None
        state = self.signal_state(timestamp)
        if state is not SignalState.RED:
            return None
        return RedLightResult(signal_state=state.value, crossed_at_frame=track.last.frame_index)
