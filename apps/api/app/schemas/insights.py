"""Figures behind the charts, over every stored decision of a business, and the read-only tools of generated screens."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.api import ExecutionStatus
from app.schemas.profile import Contract, LeverValue, SentRow


class FlowLink(Contract):
    """Orders that went from one stage to the next. Stages: arrived, fine, problem:<class>, then an ExecutionStatus."""

    source: str
    target: str
    orders: int
    at_stake_usd: float


class ProblemStat(Contract):
    problem: str
    orders: int
    at_stake_usd: float
    waiting: int
    acted: int
    worth_usd: float
    average_certainty: float
    recent: list[int]


class FixStat(Contract):
    """One set of changes. `worth_usd` and `cost_usd` are averages per order it was the best fix for.

    `acted` counts the orders it was started on, as the best fix or not. With `suggested` 0 the averages are over those.
    """

    changes: dict[str, LeverValue]
    suggested: int
    acted: int
    worth_usd: float
    cost_usd: float


class OrderPoint(Contract):
    decision_id: UUID
    external_row_id: str
    created_at: datetime
    problem: str
    status: ExecutionStatus
    chance_bad: float
    certainty: float
    unusual_score: float
    at_stake_usd: float
    cost_usd: float | None
    worth_usd: float | None
    check_ms: float


class Batch(Contract):
    """A run of consecutive orders. `worth_so_far_usd` is the running expected gain of fixes that were started."""

    first: int
    last: int
    by_status: dict[ExecutionStatus, int]
    at_stake_usd: float
    worth_so_far_usd: float
    average_certainty: float


class ValueShare(Contract):
    column: str
    value: str
    orders: int
    problems: dict[str, int]


class CertaintyBin(Contract):
    """Orders whose top answer had a certainty in [from_share, to_share).

    `known` of them have a known outcome and `right` of those were answered right; None when no order has one.
    """

    from_share: float
    to_share: float
    orders: int
    average_certainty: float | None
    known: int
    right: int | None


class UsualValue(Contract):
    """What a value looks like among orders known to be fine: a range for numbers, the commonest entry for names."""

    column: str
    low: float | None
    middle: float | None
    high: float | None
    commonest: str | None


class WhyRequest(Contract):
    row: SentRow


class Reason(Contract):
    """The chance of trouble if this one value were the usual one and everything else stayed."""

    column: str
    value: LeverValue
    usual: LeverValue
    chance_bad_if_usual: float


class Why(Contract):
    chance_bad: float
    reasons: list[Reason]


class Insights(Contract):
    orders: int
    first_at: datetime | None
    last_at: datetime | None
    known_outcomes: int
    flow: list[FlowLink]
    problems: list[ProblemStat]
    fixes: list[FixStat]
    points: list[OrderPoint]
    batches: list[Batch]
    values: list[ValueShare]
    certainty: list[CertaintyBin]
    usual: list[UsualValue]


Measure = Literal["orders", "at_stake_usd", "worth_usd", "cost_usd", "certainty", "check_ms"]
GroupBy = Literal["problem", "status", "fix", "column"]


class OrderFilter(Contract):
    problem: str | None = None
    status: ExecutionStatus | None = None
    min_at_stake_usd: float | None = Field(default=None, ge=0)


class OrdersQuery(OrderFilter):
    sort: Literal["newest", "at_stake_usd", "worth_usd", "certainty"] = "newest"
    limit: int = Field(default=10, ge=1, le=50)


class BreakdownQuery(OrderFilter):
    measure: Measure = "orders"
    group_by: GroupBy = "problem"
    column: str | None = None


class TrendQuery(OrderFilter):
    measure: Measure = "orders"
    points: int = Field(default=12, ge=2, le=40)


class TotalsQuery(OrderFilter):
    pass


class StepsQuery(Contract):
    hours: int = Field(default=24, ge=1, le=168)


class QueryResult(Contract):
    rows: list[dict[str, Any]]


QUERY_TOOLS: dict[str, type[Contract]] = {
    "orders": OrdersQuery,
    "breakdown": BreakdownQuery,
    "trend": TrendQuery,
    "totals": TotalsQuery,
    "steps": StepsQuery,
}
