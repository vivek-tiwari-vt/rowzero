"""The read-only tools of written screens. Figures are filtered and grouped in Python; no SQL comes from a caller."""

import asyncio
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
from app.services.insights import FINE, Order, mean, money, orders_of, point, runs, shown, worth_of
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
            # As everywhere: only what may go wrong puts money at stake.
            return money(order.at_stake_usd for order in orders if order.problem != FINE)
        case "worth_usd":
            return worth_of(orders)
        case "cost_usd":
            return money(order.started["total_cost_usd"] for order in orders if order.started)
    return mean([getattr(order, measure) for order in orders]) if orders else None


def listed(orders: list[Order], wanted: OrdersQuery) -> list[dict[str, Any]]:
    """Sorted as asked, newest first among equals; an order without the figure comes last."""
    ordered = orders[::-1]
    match wanted.sort:
        case "worth_usd":
            ordered.sort(
                key=lambda order: (True, order.offered["delta_ev_usd"]) if order.offered else (False, 0),
                reverse=True,
            )
        case "at_stake_usd" | "certainty":
            ordered.sort(key=lambda order: getattr(order, wanted.sort), reverse=True)
    return [point(order).model_dump(mode="json") for order in ordered[: wanted.limit]]


def fix_name(order: Order) -> str:
    """The fix the order's worth and cost are those of."""
    if not order.offered:
        return "no fix"
    return ", ".join(f"{column} = {value}" for column, value in sorted(order.offered["changes"].items()))


def breakdown(orders: list[Order], wanted: BreakdownQuery) -> list[dict[str, Any]]:
    """Largest first. Past 50 groups, the smaller ones are one last group, "everything else"."""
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
    ranked = sorted(groups.items(), key=lambda item: (-measured(item[1], wanted.measure), item[0]))
    if len(ranked) > GROUPS:
        rest = [order for _, group in ranked[GROUPS - 1 :] for order in group]
        ranked[GROUPS - 1 :] = [("everything else", rest)]
    return [
        {"group": name, "value": measured(group, wanted.measure), "orders": len(group)}
        for name, group in ranked
    ]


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


def check_grouping(group_by: str, named: bool) -> None:
    """A column is named with group_by=column and only then."""
    if named and group_by != "column":
        raise Rejected("column: only used with group_by=column.")
    if not named and group_by == "column":
        raise Rejected("column: name the column to group by.")


async def check_column(session: AsyncSession, workspace: Workspace, wanted: BreakdownQuery) -> None:
    check_grouping(wanted.group_by, wanted.column is not None)
    if wanted.column is None:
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
    orders = await orders_of(session, workspace)
    return await asyncio.to_thread(computed, orders, query)


def computed(orders: list[Order], query: Contract) -> QueryResult:
    orders = matching(orders, query)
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
