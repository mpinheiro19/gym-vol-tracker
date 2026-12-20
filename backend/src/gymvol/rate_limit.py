"""In-memory login throttling per e-mail (single API instance; see ADR-0014)."""

import math
import threading
import time
from collections import deque
from collections.abc import Callable

from fastapi import Request


class LoginRateLimiter:
    def __init__(
        self,
        max_failures: int,
        window_seconds: float,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_failures = max_failures
        self._window = window_seconds
        self._clock = clock
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, now: float) -> None:
        cutoff = now - self._window
        for key in list(self._failures):
            failures = self._failures[key]
            while failures and failures[0] <= cutoff:
                failures.popleft()
            if not failures:
                del self._failures[key]

    def retry_after(self, key: str) -> int | None:
        """Seconds until `key` may try again, or None if it is not blocked."""
        with self._lock:
            now = self._clock()
            self._prune(now)
            failures = self._failures.get(key)
            if failures is None or len(failures) < self._max_failures:
                return None
            return max(1, math.ceil(failures[0] + self._window - now))

    def record_failure(self, key: str) -> None:
        with self._lock:
            self._failures.setdefault(key, deque()).append(self._clock())

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


def get_login_limiter(request: Request) -> LoginRateLimiter:
    return request.app.state.login_limiter
