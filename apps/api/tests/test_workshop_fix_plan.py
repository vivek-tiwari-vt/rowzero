"""The best set of fixes: checked against trying every choice."""

import itertools
import uuid

from hypothesis import given, settings
from hypothesis import strategies as st

from app.services.workshop.fix_plan import CURVE_POINTS, Fix, Waiting, cents, plan, round_budgets

money = st.integers(0, 3000).map(lambda c: c / 100)
fixes = st.lists(st.tuples(money, money), max_size=3).map(
    lambda pairs: [Fix({"hold": i}, cost, worth) for i, (cost, worth) in enumerate(pairs)]
)
orders = st.lists(fixes, max_size=8).map(
    lambda lists: [Waiting(uuid.UUID(int=i), f"row-{i}", options) for i, options in enumerate(lists)]
)


def brute_force(waiting: list[Waiting], budget: float) -> int:
    choices = [
        [None, *[f for f in item.fixes if 0 < cents(f.worth_usd) >= cents(f.cost_usd)]] for item in waiting
    ]
    best = 0
    for chosen in itertools.product(*choices):
        picked = [f for f in chosen if f]
        if sum(cents(f.cost_usd) for f in picked) <= cents(budget):
            best = max(best, sum(cents(f.worth_usd) for f in picked))
    return best


@settings(max_examples=60, deadline=None)
@given(waiting=orders, budget=st.integers(0, 6000).map(lambda c: c / 100), more=money)
def test_the_plan_is_the_best_within_the_budget(waiting, budget, more) -> None:
    result = plan(waiting, budget)
    assert cents(result.cost_usd) <= cents(budget)
    assert cents(result.worth_usd) == brute_force(waiting, budget)
    assert result.worth_usd >= result.in_order_usd
    assert plan(waiting, budget + more).worth_usd >= result.worth_usd
    assert len({f.decision_id for f in result.chosen}) == len(result.chosen)
    assert all(f.cost_usd <= f.worth_usd for f in result.chosen)
    assert result.left_out == len(waiting) - len(result.chosen)
    assert 1 <= len(result.curve) <= CURVE_POINTS
    assert [p.worth_usd for p in result.curve] == sorted(p.worth_usd for p in result.curve)


@given(top=st.integers(0, 10**9))
def test_budgets_are_round_and_reach_the_top(top) -> None:
    steps = round_budgets(top)
    assert len(steps) <= CURVE_POINTS
    assert steps[-1] >= top
    assert len({b - a for a, b in itertools.pairwise([0, *steps])}) == 1
    assert str(steps[0]).rstrip("0") in {"", "1", "2", "5"}


def test_taking_orders_as_they_come_can_be_worth_less() -> None:
    waiting = [
        Waiting(uuid.UUID(int=1), "first", [Fix({}, 10, 11)]),
        Waiting(uuid.UUID(int=2), "second", [Fix({}, 10, 50)]),
    ]
    result = plan(waiting, 10)
    assert (result.worth_usd, result.in_order_usd) == (50, 11)
    assert [f.external_row_id for f in result.chosen] == ["second"]
