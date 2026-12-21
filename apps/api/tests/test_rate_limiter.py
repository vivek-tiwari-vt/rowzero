from hypothesis import given
from hypothesis import strategies as st

from app.services.rate_limiter import SlidingWindowLimiter


def test_the_limit_holds_inside_the_window_and_frees_up_as_it_slides() -> None:
    now = [0.0]
    limiter = SlidingWindowLimiter(limit=3, window_s=900, clock=lambda: now[0])
    assert [limiter.take("judge") for _ in range(3)] == [0.0, 0.0, 0.0]
    assert limiter.take("judge") == 900
    assert limiter.take("someone-else") == 0.0

    now[0] = 600.0
    assert limiter.take("judge") == 300
    now[0] = 900.0
    assert [limiter.take("judge") for _ in range(4)] == [0.0, 0.0, 0.0, 900]


def test_a_request_for_several_units_is_all_or_nothing() -> None:
    now = [0.0]
    limiter = SlidingWindowLimiter(limit=300, window_s=900, clock=lambda: now[0])
    assert limiter.take("judge", 64) == 0.0
    now[0] = 10.0
    assert limiter.take("judge", 200) == 0.0
    assert limiter.take("judge", 64) == 890, "64 more need the first 64 to leave the window"
    assert limiter.take("judge", 36) == 0.0
    assert limiter.take("judge", 301) > 0
    assert limiter.take("fresh", 301) == 900


@given(
    st.lists(
        st.tuples(st.floats(min_value=0, max_value=50), st.integers(min_value=1, max_value=4)), max_size=60
    ),
    st.integers(min_value=1, max_value=8),
)
def test_no_window_ever_holds_more_than_the_limit(steps: list[tuple[float, int]], limit: int) -> None:
    now = [0.0]
    limiter = SlidingWindowLimiter(limit=limit, window_s=100, clock=lambda: now[0])
    granted: list[float] = []
    for gap, units in steps:
        now[0] += gap
        wait = limiter.take("key", units)
        if wait == 0:
            granted.extend([now[0]] * units)
        else:
            assert wait > 0
        assert sum(moment > now[0] - 100 for moment in granted) <= limit
