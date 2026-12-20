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

    def begin_attempt(self, key: str) -> int | None:
        """Count a login attempt for `key` before the password is checked.

        Returns the seconds until `key` may try again if it is blocked, or None if the attempt
        may proceed. The attempt counts as a failure from the start, atomically, so concurrent
        requests cannot all pass the check before any failure is recorded; a successful login
        then calls `reset`.
        """
        with self._lock:
            now = self._clock()
            self._prune(now)
            failures = self._failures.setdefault(key, deque())
            if len(failures) >= self._max_failures:
                return max(1, math.ceil(failures[0] + self._window - now))
            failures.append(now)
            return None

    def cancel_attempt(self, key: str) -> None:
        """Undo the latest attempt counted for `key`, when the login ended without a verdict.

        Used when checking the password failed with a server error (e.g. the database is down):
        such an attempt says nothing about the password, so it must not count towards the block.
        With concurrent requests the removed entry may belong to another request; the count is
        what matters, and Retry-After may differ by a few seconds. No effect if `key` has no
        attempts (already reset or pruned).
        """
        with self._lock:
            failures = self._failures.get(key)
            if failures:
                failures.pop()
                if not failures:
                    del self._failures[key]

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


def get_login_limiter(request: Request) -> LoginRateLimiter:
    return request.app.state.login_limiter
