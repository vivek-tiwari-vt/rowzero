"""The read-only tools of written screens. Figures are filtered and grouped in Python; no SQL comes from a caller."""

from collections import defaultdict
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Workspace
from app.schemas.insights import (
    BreakdownQuery,
    OrderFilter,
    OrdersQuery,
    QueryResult,
    StepsQuery,
    TotalsQuery,
    TrendQuery,
)
from app.schemas.profile import Contract
from app.services.access import Viewer
from app.services.context_bundle import feature_kinds
from app.services.insights import Order, mean, money, orders_of, point, runs, shown, worth_of
from app.services.observability import overview
from app.services.workspaces import Rejected, active_policy

GROUPS = 50
MEASURES = ("orders", "at_stake_usd", "worth_usd", "cost_usd", "certainty", "check_ms")


def matching(orders: list[Order], wanted: OrderFilter) -> list[Order]:
    return [
        order
        for order in orders
        if (wanted.problem is None or order.problem == wanted.problem)
        and (wanted.status is None or order.status == wanted.status)
        and (wanted.min_at_stake_usd is None or order.at_stake_usd >= wanted.min_at_stake_usd)
    ]


def measured(orders: list[Order], measure: str) -> float | None:
    """None for an average of no orders."""
    match measure:
        case "orders":
            return len(orders)
        case "at_stake_usd":
            return money(order.at_stake_usd for order in orders)
        case "worth_usd":
            return worth_of(orders)
        case "cost_usd":
            return money(order.started["total_cost_usd"] for order in orders if order.started)
    return mean([getattr(order, measure) for order in orders]) if orders else None


def listed(orders: list[Order], wanted: OrdersQuery) -> list[dict[str, Any]]:
    """Sorted as asked, newest first among equals; an order without the figure comes last."""
    points = [point(order) for order in reversed(orders)]
    if wanted.sort != "newest":
        points.sort(
            key=lambda row: (getattr(row, wanted.sort) is not None, getattr(row, wanted.sort) or 0),
            reverse=True,
        )
    return [row.model_dump(mode="json") for row in points[: wanted.limit]]


def fix_name(order: Order) -> str:
    if not order.best_fix:
        return "no fix"
    return ", ".join(f"{column} = {value}" for column, value in sorted(order.best_fix["changes"].items()))


def breakdown(orders: list[Order], wanted: BreakdownQuery) -> list[dict[str, Any]]:
    """The largest 50 groups, largest first."""
    groups: dict[str, list[Order]] = defaultdict(list)
    for order in orders:
        match wanted.group_by:
            case "column":
                name = shown(order.values.get(wanted.column))
            case "fix":
                name = fix_name(order)
            case _:
                name = getattr(order, wanted.group_by)
        groups[name].append(order)
    rows = [
        {"group": name, "value": measured(group, wanted.measure), "orders": len(group)}
        for name, group in groups.items()
    ]
    return sorted(rows, key=lambda row: (-row["value"], row["group"]))[:GROUPS]


def trend(orders: list[Order], wanted: TrendQuery) -> list[dict[str, Any]]:
    """Runs of consecutive matching orders, oldest first, counted among the matching ones."""
    rows, first = [], 1
    for run in runs(orders, wanted.points):
        rows.append(
            {
                "first": first,
                "last": first + len(run) - 1,
                "at": run[-1].created_at.isoformat(),
                "value": measured(run, wanted.measure),
                "orders": len(run),
            }
        )
        first += len(run)
    return rows


async def check_column(session: AsyncSession, workspace: Workspace, wanted: BreakdownQuery) -> None:
    if wanted.column is None:
        if wanted.group_by == "column":
            raise Rejected("column: name the column to group by.")
        return
    readable = feature_kinds(workspace, await active_policy(session, workspace))
    if wanted.column not in readable:
        raise Rejected(f"column: {wanted.column!r} is not one of {sorted(readable)}.")


async def answer(session: AsyncSession, viewer: Viewer, workspace: Workspace, query: Contract) -> QueryResult:
    """`query` is one of the models in QUERY_TOOLS, already validated."""
    if isinstance(query, StepsQuery):
        found = await overview(session, viewer, query.hours, workspace)
        return QueryResult(rows=[step.model_dump() for step in found.steps])
    if isinstance(query, BreakdownQuery):
        await check_column(session, workspace, query)
    orders = matching(await orders_of(session, workspace), query)
    match query:
        case OrdersQuery():
            rows = listed(orders, query)
        case BreakdownQuery():
            rows = breakdown(orders, query)
        case TrendQuery():
            rows = trend(orders, query)
        case TotalsQuery():
            rows = [{measure: measured(orders, measure) for measure in MEASURES}]
    return QueryResult(rows=rows)
