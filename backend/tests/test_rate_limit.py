import threading

from gymvol.rate_limit import LoginRateLimiter
from tests.conftest import FakeClock


def test_blocks_after_max_attempts_until_the_window_passes(clock: FakeClock) -> None:
    limiter = LoginRateLimiter(max_failures=5, window_seconds=900, clock=clock)

    assert [limiter.begin_attempt("a") for _ in range(5)] == [None] * 5
    clock.advance(100)
    assert limiter.begin_attempt("a") == 800
    assert limiter.begin_attempt("b") is None  # keys are independent

    clock.advance(800)
    assert limiter.begin_attempt("a") is None


def test_reset_clears_the_count(clock: FakeClock) -> None:
    limiter = LoginRateLimiter(max_failures=5, window_seconds=900, clock=clock)
    for _ in range(4):
        limiter.begin_attempt("a")

    limiter.reset("a")

    assert [limiter.begin_attempt("a") for _ in range(5)] == [None] * 5


def test_cancel_attempt_undoes_the_latest_attempt(clock: FakeClock) -> None:
    limiter = LoginRateLimiter(max_failures=5, window_seconds=900, clock=clock)
    for _ in range(5):
        limiter.begin_attempt("a")

    limiter.cancel_attempt("a")

    assert limiter.begin_attempt("a") is None
    assert limiter.begin_attempt("a") is not None


def test_cancel_attempt_without_attempts_is_a_no_op(clock: FakeClock) -> None:
    limiter = LoginRateLimiter(max_failures=5, window_seconds=900, clock=clock)

    limiter.cancel_attempt("a")
    limiter.begin_attempt("a")
    limiter.cancel_attempt("a")
    limiter.cancel_attempt("a")

    assert [limiter.begin_attempt("a") for _ in range(5)] == [None] * 5


def test_concurrent_attempts_cannot_exceed_the_limit() -> None:
    limiter = LoginRateLimiter(max_failures=5, window_seconds=900)
    start = threading.Barrier(20)
    results: list[int | None] = []
    lock = threading.Lock()

    def attempt() -> None:
        start.wait()
        outcome = limiter.begin_attempt("a")
        with lock:
            results.append(outcome)

    threads = [threading.Thread(target=attempt) for _ in range(20)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert results.count(None) == 5
    assert len(results) == 20
