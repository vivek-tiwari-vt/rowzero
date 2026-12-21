import time
from collections import deque
from collections.abc import Callable

WINDOW_S = 15 * 60


class SlidingWindowLimiter:
    """At most `limit` units per key in any window. Kept in this process: one API process is assumed.

    shortcut: counts live in memory, so two API processes would each allow the full limit; move the
    counts to Redis when the API runs as more than one process.
    """

    def __init__(
        self, limit: int, window_s: float = WINDOW_S, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.limit = limit
        self.window_s = window_s
        self.clock = clock
        self.hits: dict[str, deque[float]] = {}

    def take(self, key: str, units: int = 1) -> float:
        """Record `units` for the key and return 0, or record nothing and return the seconds to wait."""
        now = self.clock()
        hits = self.hits.setdefault(key, deque())
        while hits and hits[0] <= now - self.window_s:
            hits.popleft()
        excess = len(hits) + units - self.limit
        if excess > 0:
            if not hits:
                del self.hits[key]
                return self.window_s
            return max(hits[min(excess, len(hits)) - 1] + self.window_s - now, 0.001)
        hits.extend([now] * units)
        return 0.0
