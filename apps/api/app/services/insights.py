"""The figures behind the charts and "why", over every stored decision of a business.

The arithmetic is pure functions over plain rows. Two rules hold in all of them: money at stake is added in whole
cents, and worth and cost as a total count only fixes that were started, as `workspace_kpis` does.
"""

import asyncio
import math
from bisect import bisect_right
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, Policy, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import RescueAction
from app.schemas.gpu import GPUContextBundle
from app.schemas.insights import (
    Batch,
    CertaintyBin,
    FixStat,
    FlowLink,
    Insights,
    OrderPoint,
    ProblemStat,
    Reason,
    UsualValue,
    ValueShare,
    Why,
)
from app.schemas.profile import LeverValue
from app.services.activity import utc
from app.services.context_bundle import feature_kinds
from app.services.gpu_client import GpuClient
from app.services.observability import CHUNK, percentile
from app.services.scoring import Meter, sweep
from app.services.workspaces import EXECUTED, NO_ACTION, active_policy, ending

FINE = "fine"
NOT_GIVEN = "not given"
BATCHES = 24
CERTAINTY_EDGES = [step / 10 for step in range(11)]
# A stored amount is read as at most this, so that sums and averages of guests' orders cannot overflow.
MOST_USD = 1e12
# Until an order is this old, nobody knows how it ended unless a person has said.
ENDS_AFTER = timedelta(days=1)


@dataclass(frozen=True)
class Order:
    """A stored decision, reduced to what the figures need. `problem` is FINE when nothing was flagged."""

    decision_id: UUID
    external_row_id: str
    created_at: datetime
    status: str
    problem: str
    predicted_class: str
    certainty: float
    chance_bad: float
    unusual_score: float
    at_stake_usd: float
    check_ms: float
    best_fix: dict[str, Any] | None = None
    executed_action: dict[str, Any] | None = None
    truth: str | None = None
    values: dict[str, Any] = field(default_factory=dict)

    @property
    def started(self) -> dict[str, Any] | None:
        return self.executed_action if self.status in EXECUTED else None

    @property
    def offered(self) -> dict[str, Any] | None:
        """The fix that was started, or else the best one on offer."""
        return self.started or self.best_fix


def problem_of(status: str, predicted: str, chances: dict[str, float], safe: list[str]) -> str:
    """A flagged order whose top answer is a fine one is counted under its likeliest problem."""
    if status == NO_ACTION:
        return FINE
    problems = {name: chance for name, chance in chances.items() if name not in safe}
    if predicted not in safe or not problems:
        return predicted
    return max(problems, key=problems.get)


def bounded(amount: float) -> float:
    return max(-MOST_USD, min(amount, MOST_USD))


def priced_within(fix: dict[str, Any] | None) -> dict[str, Any] | None:
    return fix and fix | {name: bounded(fix[name]) for name in ("delta_ev_usd", "total_cost_usd")}


def as_orders(rows: list[Any], replayed: dict[str, Any], now: datetime) -> list[Order]:
    return [
        Order(
            decision_id=row.id,
            external_row_id=row.external_row_id,
            created_at=utc(row.created_at),
            status=row.execution_status,
            problem=problem_of(
                row.execution_status, row.predicted_class, row.class_probabilities, row.safe_classes
            ),
            predicted_class=row.predicted_class,
            certainty=max(row.class_probabilities.values(), default=0.0),
            chance_bad=1 - row.p_safe,
            unusual_score=row.ood_score,
            at_stake_usd=bounded(row.value_at_risk_usd),
            check_ms=row.gpu_latency_ms,
            best_fix=priced_within(row.recommended_action),
            executed_action=priced_within(row.executed_action),
            truth=ending(
                row.ground_truth_label,
                row.external_row_id,
                row.masked_payload,
                replayed if utc(row.created_at) <= now - ENDS_AFTER else {},
            ),
            values=row.masked_payload,
        )
        for row in rows
    ]


async def orders_of(session: AsyncSession, workspace: Workspace, now: datetime | None = None) -> list[Order]:
    """Every stored decision of the business, oldest first. Other requests run between its chunks."""
    query = (
        select(
            StreamDecision.id,
            StreamDecision.external_row_id,
            StreamDecision.created_at,
            StreamDecision.execution_status,
            StreamDecision.predicted_class,
            StreamDecision.class_probabilities,
            StreamDecision.p_safe,
            StreamDecision.ood_score,
            StreamDecision.value_at_risk_usd,
            StreamDecision.gpu_latency_ms,
            StreamDecision.recommended_action,
            StreamDecision.executed_action,
            StreamDecision.ground_truth_label,
            StreamDecision.masked_payload,
            Policy.safe_classes,
        )
        .join(Policy, Policy.id == StreamDecision.policy_id)
        .where(StreamDecision.workspace_id == workspace.id)
        .order_by(StreamDecision.created_at, StreamDecision.id)
    )
    rows = []
    stored = await session.stream(query.execution_options(yield_per=CHUNK))
    async for chunk in stored.partitions():
        rows.extend(chunk)
        await asyncio.sleep(0)
    now = now or datetime.now(UTC)
    replayed = {}
    # The stored rows are read only when some order is old enough to have an ending and nobody gave one.
    if any(row.ground_truth_label is None and utc(row.created_at) <= now - ENDS_AFTER for row in rows):
        endings = await session.stream(
            select(WorkspaceRow.external_row_id, WorkspaceRow.ground_truth_label, WorkspaceRow.masked_payload)
            .where(WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == "stream")
            .order_by(WorkspaceRow.position)
            .execution_options(yield_per=CHUNK)
        )
        async for chunk in endings.partitions():
            replayed.update((row.external_row_id, row) for row in chunk)
            await asyncio.sleep(0)
    return await asyncio.to_thread(as_orders, rows, replayed, now)


def money(amounts: Iterable[float]) -> float:
    return sum(round(amount * 100) for amount in amounts) / 100


def mean(numbers: list[float]) -> float:
    return math.fsum(numbers) / len(numbers) if numbers else 0.0


def worth_of(orders: list[Order]) -> float:
    return sum((order.started["delta_ev_usd"] for order in orders if order.started), 0.0)


def plain(value: Any) -> Any:
    """True and False as the text the model reads them as; the contract's values have no boolean."""
    return str(value).lower() if isinstance(value, bool) else value


def shown(value: Any) -> str:
    return NOT_GIVEN if value is None else str(plain(value))


def runs[T](items: list[T], count: int) -> list[list[T]]:
    """`items` cut into at most `count` runs of consecutive ones, their lengths no more than one apart."""
    count = min(count, len(items))
    return [items[len(items) * n // count : len(items) * (n + 1) // count] for n in range(count)]


def point(order: Order) -> OrderPoint:
    fix = order.offered
    return OrderPoint(
        decision_id=order.decision_id,
        external_row_id=order.external_row_id,
        created_at=order.created_at,
        problem=order.problem,
        status=order.status,
        chance_bad=order.chance_bad,
        certainty=order.certainty,
        unusual_score=order.unusual_score,
        at_stake_usd=order.at_stake_usd,
        cost_usd=fix["total_cost_usd"] if fix else None,
        worth_usd=fix["delta_ev_usd"] if fix else None,
        check_ms=order.check_ms,
    )


def flow(orders: list[Order]) -> list[FlowLink]:
    links: dict[tuple[str, str], list[float]] = defaultdict(list)
    for order in orders:
        stage = FINE if order.problem == FINE else f"problem:{order.problem}"
        links["arrived", stage].append(order.at_stake_usd)
        links[stage, order.status].append(order.at_stake_usd)
    return [
        FlowLink(source=source, target=target, orders=len(amounts), at_stake_usd=money(amounts))
        for (source, target), amounts in sorted(
            links.items(), key=lambda link: (link[0][0] != "arrived", link[0])
        )
    ]


def problems(orders: list[Order]) -> list[ProblemStat]:
    """Most frequent first. `recent` is the number of each in every batch."""
    batched = [Counter(order.problem for order in run) for run in runs(orders, BATCHES)]
    found: dict[str, list[Order]] = defaultdict(list)
    for order in orders:
        if order.problem != FINE:
            found[order.problem].append(order)
    return [
        ProblemStat(
            problem=name,
            orders=len(group),
            at_stake_usd=money(order.at_stake_usd for order in group),
            waiting=sum(order.status == "awaiting_approval" for order in group),
            acted=sum(order.status in EXECUTED for order in group),
            worth_usd=worth_of(group),
            average_certainty=mean([order.certainty for order in group]),
            recent=[counts[name] for counts in batched],
        )
        for name, group in sorted(found.items(), key=lambda item: (-len(item[1]), item[0]))
    ]


def changes_of(fix: dict[str, Any]) -> tuple:
    return tuple(sorted(fix["changes"].items()))


def fixes(orders: list[Order]) -> list[FixStat]:
    """By set of changes, the most often suggested first. A fix only ever started as an alternative
    has `suggested` 0, and its worth and cost are averages over the orders it was started on."""
    suggested: dict[tuple, list[dict[str, Any]]] = defaultdict(list)
    started: dict[tuple, list[dict[str, Any]]] = defaultdict(list)
    for order in orders:
        if order.best_fix:
            suggested[changes_of(order.best_fix)].append(order.best_fix)
        if order.started:
            started[changes_of(order.started)].append(order.started)
    found = []
    for changes in sorted(
        suggested.keys() | started.keys(), key=lambda key: (-len(suggested.get(key, [])), str(key))
    ):
        priced = suggested.get(changes) or started[changes]
        found.append(
            FixStat(
                changes=dict(changes),
                suggested=len(suggested.get(changes, [])),
                acted=len(started.get(changes, [])),
                worth_usd=mean([fix["delta_ev_usd"] for fix in priced]),
                cost_usd=mean([fix["total_cost_usd"] for fix in priced]),
            )
        )
    return found


def batches(orders: list[Order]) -> list[Batch]:
    done, first, worth = [], 1, 0.0
    for run in runs(orders, BATCHES):
        for order in run:
            worth += order.started["delta_ev_usd"] if order.started else 0.0
        done.append(
            Batch(
                first=first,
                last=first + len(run) - 1,
                by_status=Counter(order.status for order in run),
                at_stake_usd=money(order.at_stake_usd for order in run),
                worth_so_far_usd=worth,
                average_certainty=mean([order.certainty for order in run]),
            )
        )
        first += len(run)
    return done


def value_shares(orders: list[Order], columns: dict[str, str]) -> list[ValueShare]:
    """For every column of names: how often each occurs, a missing one as "not given"."""
    shares = []
    for column in (name for name, kind in columns.items() if kind == "categorical"):
        found: dict[str, list[Order]] = defaultdict(list)
        for order in orders:
            found[shown(order.values.get(column))].append(order)
        shares.extend(
            ValueShare(
                column=column,
                value=value,
                orders=len(group),
                problems=Counter(order.problem for order in group if order.problem != FINE),
            )
            for value, group in sorted(found.items(), key=lambda item: (-len(item[1]), item[0]))
        )
    return shares


def certainty_bins(orders: list[Order]) -> list[CertaintyBin]:
    """Ten bins over all orders. `right` counts among the `known` ones of a bin."""
    if not orders:
        return []
    any_known = any(order.truth is not None for order in orders)
    bins: list[list[Order]] = [[] for _ in CERTAINTY_EDGES[1:]]
    for order in orders:
        bins[min(bisect_right(CERTAINTY_EDGES, order.certainty), len(bins)) - 1].append(order)
    return [
        CertaintyBin(
            from_share=low,
            to_share=high,
            orders=len(group),
            average_certainty=mean([order.certainty for order in group]) if group else None,
            known=sum(order.truth is not None for order in group),
            right=sum(order.predicted_class == order.truth for order in group) if any_known else None,
        )
        for low, high, group in zip(CERTAINTY_EDGES[:-1], CERTAINTY_EDGES[1:], bins, strict=True)
    ]


Example = tuple[dict[str, Any], str | None, str]


def usual_values(
    examples: list[Example], safe: list[str], columns: dict[str, str]
) -> list[tuple[UsualValue, LeverValue]]:
    """For each column, what it looks like among `(row, answer, source)` examples whose answer is a fine one.

    Corrected rows are left out. The second of each pair is the single usual value: the middle, or the commonest.
    """
    fine = [row for row, answer, source in examples if answer in safe and source != "override"]
    found = []
    for column, kind in columns.items():
        present = [plain(row[column]) for row in fine if row.get(column) is not None]
        low = middle = high = commonest = None
        if kind == "numeric":
            numbers = [value for value in present if isinstance(value, int | float) and math.isfinite(value)]
            if not numbers:
                continue
            low, middle, high = (percentile(numbers, percent) for percent in (10, 50, 90))
            value = middle
        elif kind == "categorical" and present:
            counts = Counter(present)
            value = max(counts, key=lambda entry: (counts[entry], str(entry)))
            commonest = str(value)
        else:
            continue
        shape = UsualValue(column=column, low=low, middle=middle, high=high, commonest=commonest)
        found.append((shape, value))
    return found


async def usual_in(
    session: AsyncSession, workspace: Workspace, policy: Policy
) -> list[tuple[UsualValue, LeverValue]]:
    """`usual_values` over the business's switched-on examples and its checked rows."""
    examples = await session.execute(
        union_all(
            select(AnchorRow.row_payload, AnchorRow.assigned_label, AnchorRow.source).where(
                AnchorRow.workspace_id == workspace.id, AnchorRow.is_enabled
            ),
            select(WorkspaceRow.masked_payload, WorkspaceRow.ground_truth_label, WorkspaceRow.split).where(
                WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == "validation"
            ),
        )
    )
    return usual_values(
        [tuple(row) for row in examples], policy.safe_classes, feature_kinds(workspace, policy)
    )


def summarise(orders: list[Order], columns: dict[str, str], usual: list[UsualValue]) -> Insights:
    """`columns` are those the model may read, with their kinds."""
    return Insights(
        orders=len(orders),
        first_at=orders[0].created_at if orders else None,
        last_at=orders[-1].created_at if orders else None,
        known_outcomes=sum(order.truth is not None for order in orders),
        flow=flow(orders),
        problems=problems(orders),
        fixes=fixes(orders),
        points=[point(order) for order in orders],
        batches=batches(orders),
        values=value_shares(orders, columns),
        certainty=certainty_bins(orders),
        usual=usual,
    )


async def insights(session: AsyncSession, workspace: Workspace, now: datetime | None = None) -> Insights:
    orders = await orders_of(session, workspace, now)
    policy = await active_policy(session, workspace)
    columns = feature_kinds(workspace, policy)
    usual = [shape for shape, _ in await usual_in(session, workspace, policy)] if orders else []
    return await asyncio.to_thread(summarise, orders, columns, usual)


async def why(
    gpu: GpuClient,
    bundle: GPUContextBundle,
    row: dict[str, Any],
    usual: list[tuple[UsualValue, LeverValue]],
) -> Why:
    """Scores the masked row and, in the same batch, one copy per unusual value with only that value made usual.

    The reason that would lower the chance of trouble most comes first.
    """
    own = {name: plain(value) for name, value in row.items()}
    changed = [
        (shape.column, value)
        for shape, value in usual
        if isinstance(own.get(shape.column), str | int | float) and own[shape.column] != value
    ]
    swaps = [
        RescueAction(changes={column: value}, direct_cost_usd=0, friction_rate=0) for column, value in changed
    ]
    baseline, scored = await sweep(gpu, bundle, row, swaps, 0.0, Meter())
    reasons = [
        Reason(column=column, value=own[column], usual=value, chance_bad_if_usual=1 - after.p_safe_after)
        for (column, value), after in zip(changed, scored, strict=True)
    ]
    return Why(
        chance_bad=1 - baseline.p_safe,
        reasons=sorted(reasons, key=lambda reason: (reason.chance_bad_if_usual, reason.column)),
    )
