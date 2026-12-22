"""The best set of waiting fixes within a budget: one per order, solved exactly with SciPy's HiGHS."""

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import count
from uuid import UUID

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from app.schemas.profile import LeverValue
from app.schemas.workshop import BudgetPoint, FixPlan, PlannedFix

CURVE_POINTS = 12
SOLVE_S = 1.0


@dataclass(frozen=True)
class Fix:
    """`worth_usd` is what the fix is expected to save, before `cost_usd` is taken off."""

    changes: dict[str, LeverValue]
    cost_usd: float
    worth_usd: float


@dataclass(frozen=True)
class Waiting:
    """One waiting order and its priced fixes, the recommended one first."""

    decision_id: UUID
    external_row_id: str
    fixes: Sequence[Fix]


def cents(usd: float) -> int:
    return round(usd * 100)


def usable(waiting: Sequence[Waiting], budget: int) -> list[tuple[int, Fix]]:
    """Fixes worth buying: affordable, worth something, and not costing more than they are worth."""
    return [
        (order, fix)
        for order, item in enumerate(waiting)
        for fix in item.fixes
        if cents(fix.worth_usd) > 0 and cents(fix.cost_usd) <= min(budget, cents(fix.worth_usd))
    ]


def in_order(options: list[tuple[int, Fix]], budget: int) -> list[tuple[int, Fix]]:
    """What the budget buys taking orders as they came: each gets its first fix that still fits."""
    bought: list[tuple[int, Fix]] = []
    done: set[int] = set()
    for order, fix in options:
        if order not in done and cents(fix.cost_usd) <= budget:
            budget -= cents(fix.cost_usd)
            done.add(order)
            bought.append((order, fix))
    return bought


def worth(chosen: list[tuple[int, Fix]]) -> int:
    return sum(cents(fix.worth_usd) for _, fix in chosen)


def best(options: list[tuple[int, Fix]], budget: int) -> list[tuple[int, Fix]]:
    if not options:
        return []
    orders = sorted({order for order, _ in options})
    one_each = np.array([[order == wanted for order, _ in options] for wanted in orders], dtype=float)
    costs = np.array([cents(fix.cost_usd) for _, fix in options], dtype=float)
    solved = milp(
        c=-np.array([cents(fix.worth_usd) for _, fix in options], dtype=float),
        constraints=[LinearConstraint(one_each, ub=1), LinearConstraint(costs[None, :], ub=budget)],
        integrality=np.ones(len(options)),
        bounds=Bounds(0, 1),
        # Past the limit the best set found so far is used, never less than arrival order.
        options={"mip_rel_gap": 0, "time_limit": SOLVE_S},
    )
    chosen = [] if solved.x is None else [o for o, x in zip(options, solved.x, strict=True) if x > 0.5]
    arrival = in_order(options, budget)
    spent = sum(cents(fix.cost_usd) for _, fix in chosen)
    return chosen if spent <= budget and worth(chosen) >= worth(arrival) else arrival


def round_budgets(top: int) -> list[int]:
    """At most CURVE_POINTS budgets in cents, a 1, 2 or 5 apart, the last at or over `top`."""
    sizes = (base * 10**power for power in count() for base in (1, 2, 5))
    step = next(size for size in sizes if size * CURVE_POINTS >= top)
    return list(range(step, top + step, step)) or [0]


def plan(waiting: Sequence[Waiting], budget_usd: float) -> FixPlan:
    """The fixes worth the most within the budget, one per order, and what other budgets would buy."""
    budget = max(cents(budget_usd), 0)
    chosen = best(usable(waiting, budget), budget)
    every = sum(max((cents(f.cost_usd) for f in item.fixes), default=0) for item in waiting)
    curve = []
    for at in round_budgets(max(budget, every)):
        bought = best(usable(waiting, at), at)
        curve.append(BudgetPoint(budget_usd=at / 100, worth_usd=worth(bought) / 100, fixes=len(bought)))
    return FixPlan(
        solver="highs",
        waiting=len(waiting),
        budget_usd=budget_usd,
        chosen=[
            PlannedFix(
                decision_id=waiting[order].decision_id,
                external_row_id=waiting[order].external_row_id,
                changes=fix.changes,
                cost_usd=fix.cost_usd,
                worth_usd=fix.worth_usd,
            )
            for order, fix in chosen
        ],
        left_out=len(waiting) - len(chosen),
        cost_usd=sum(cents(fix.cost_usd) for _, fix in chosen) / 100,
        worth_usd=worth(chosen) / 100,
        in_order_usd=worth(in_order(usable(waiting, budget), budget)) / 100,
        curve=curve,
    )
