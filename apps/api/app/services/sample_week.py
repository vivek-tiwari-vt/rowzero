"""Lays the orders of the demo businesses over the past week. Only times change, never a duration.

Health samples, uptime, response times and model scores are not touched: they stay what was measured.
"""

import json
import logging
import random
import uuid
from bisect import bisect_left
from collections import defaultdict
from datetime import datetime, timedelta
from itertools import accumulate

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import (
    Activity,
    AnchorRow,
    AutomationRule,
    Delivery,
    DemoSeed,
    PracticeOrder,
    Span,
    StreamDecision,
    WorkflowRun,
    Workspace,
)
from app.services.activity import LONGEST_LAG, utc
from app.services.replay_rows import drop_old
from app.services.restore import is_idle, public_demos, seeded_state
from app.services.stream_manager import StreamManager
from app.services.workshop.pool import CORRECTIONS
from app.services.workspaces import Conflict

# Just under seven days, so that no step is already older than the seven the record keeps.
WINDOW = timedelta(days=6, hours=20)
SEED = "rowzero-week"
logger = logging.getLogger(__name__)


def hours(quiet: float, **busy: tuple[range, float]) -> list[float]:
    """How many orders each UTC hour of a day gets, in proportion."""
    day = [quiet] * 24
    for span, weight in busy.values():
        for hour in span:
            day[hour] = weight
    return day


ALL_DAY = hours(1, office=(range(8, 18), 3))
RHYTHMS = {
    # A shop: most in the evening.
    "fintech_checkout": hours(1, day=(range(9, 17), 3), evening=(range(17, 23), 7)),
    # Jobs are queued by day and again as a night batch.
    "nebius_gpu_finops": hours(2, work=(range(9, 19), 5), night=(range(22, 24), 4)),
    "saas_churn_guard": hours(0.3, office=(range(8, 18), 4)),
    "supply_chain_tariff": hours(1.5, arrivals=(range(4, 12), 4)),
    # A factory: two full shifts and a thin night shift, with a dip at each change.
    "cnc_yield_guard": hours(
        1.5, early=(range(6, 14), 5), late=(range(14, 22), 4), change=(range(13, 15), 2)
    ),
    "clinical_readmission": hours(0.3, morning=(range(8, 14), 5), afternoon=(range(14, 19), 3)),
}


def lay(lags: list[timedelta], now: datetime, rhythm: list[float], seed: str) -> list[datetime]:
    """New times for orders given in the order they were scored, the newest within the last hour.

    `lags` says for each how long after it the latest thing that belongs to it happened; none of that may
    land after `now`, so an order with a long lag sits that far back. No order overtakes another.
    """
    chance = random.Random(seed)
    start, end = now - WINDOW, now - timedelta(minutes=chance.uniform(2, 20))
    edges = [start]
    while edges[-1] < end:
        next_hour = edges[-1].replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        edges.append(min(next_hour, end))
    spans = list(zip(edges, edges[1:], strict=False))
    weights = [rhythm[a.hour] * (b - a).total_seconds() for a, b in spans]
    totals = list(accumulate(weights))
    times = []
    for number in range(len(lags)):
        mark = (number + chance.random()) / len(lags) * totals[-1]
        index = min(bisect_left(totals, mark), len(spans) - 1)
        a, b = spans[index]
        times.append(a + (b - a) * (1 - (totals[index] - mark) / weights[index]))
    if times:
        times[-1] = end
    # Never two at one time: orders that tie would be listed by id, not in the order they were scored.
    tick = timedelta(microseconds=1)
    following = end + tick
    for number in reversed(range(len(times))):
        following = times[number] = min(times[number], following - tick, now - lags[number])
    return times


async def check_same_database(session: AsyncSession, orders: list[uuid.UUID]) -> None:
    """Conflict unless every one of these orders, as the API named them, is in this database."""
    found = await session.scalars(select(StreamDecision.id).where(StreamDecision.id.in_(orders)))
    if set(orders) - set(found):
        raise Conflict(
            "The API holds orders that this database does not: give DATABASE_URL the API's database."
        )


async def spread(session: AsyncSession, now: datetime) -> dict[str, int]:
    """Moves the orders of every seeded demo business, with all that belongs to them, and stores what the
    seed left there as what `restore` returns to. The caller commits.

    Returns how many orders moved in each. A business with no rule was not seeded and is left alone, as is
    one whose week was laid out before. Conflict when an order was answered long after it was scored.
    """
    demos = await session.scalars(
        select(Workspace)
        .where(Workspace.owner_team_id.is_(None), Workspace.owner_guest_hash.is_(None))
        .order_by(Workspace.slug)
    )
    moved = {}
    for workspace in demos.all():
        moved[workspace.slug] = 0
        seeded = await session.scalar(
            select(AutomationRule.id).where(AutomationRule.workspace_id == workspace.id).limit(1)
        )
        orders = list(
            await session.scalars(
                select(StreamDecision)
                .where(StreamDecision.workspace_id == workspace.id)
                .order_by(StreamDecision.created_at, StreamDecision.id)
            )
        )
        if not seeded or not orders:
            continue
        stored = await session.scalar(select(DemoSeed).where(DemoSeed.workspace_id == workspace.id))
        # Laid out before, unless the orders were reset since. What was stored then stays: a later run
        # must not take in what visitors have changed.
        if stored and uuid.UUID(stored.state["last_order"]) in {order.id for order in orders}:
            continue
        belongs = await belongings(session, workspace, orders)
        lags = []
        for order in orders:
            latest = [getattr(row, name) for row, name in belongs[order.id]]
            made = utc(order.created_at)
            lags.append(max([utc(at) - made for at in latest if at] + [timedelta()]))
        if max(lags) > LONGEST_LAG:
            raise Conflict(
                f"{workspace.slug}: an order was answered {max(lags)} after it was scored, so its week "
                "cannot be laid out. Rebuild the demo database and run make demo-seed again."
            )
        rhythm = RHYTHMS.get(workspace.industry_template, ALL_DAY)
        times = lay(lags, now, rhythm, f"{SEED}:{workspace.slug}")
        for order, time in zip(orders, times, strict=True):
            shift = time - utc(order.created_at)
            for row, name in [(order, "created_at"), *belongs[order.id]]:
                if at := getattr(row, name):
                    setattr(row, name, utc(at) + shift)
        state = await seeded_state(session, workspace) | {"last_order": str(orders[-1].id)}
        if stored:
            stored.state = state
        else:
            session.add(DemoSeed(workspace_id=workspace.id, state=state))
        moved[workspace.slug] = len(orders)
    return moved


async def keep_week(
    sessions: async_sessionmaker[AsyncSession], streams: StreamManager, now: datetime
) -> str | None:
    """For the heartbeat: a seeded demo that is idle, and whose newest seeded order is more than a day old,
    moves all its orders and what belongs to them forward by whole days. One business at a time, never while
    it replays or a workflow of it is open. Returns the slug of the one that moved. A business that cannot
    be moved is logged and does not stop the others.
    """
    async with sessions() as session:
        demos = [(workspace.id, workspace.slug) for workspace in await public_demos(session)]
    for workspace_id, slug in demos:
        if streams.stream(slug).running:
            continue
        try:
            async with sessions() as session:
                stored = await session.scalar(select(DemoSeed).where(DemoSeed.workspace_id == workspace_id))
                if not stored or "last_order" not in stored.state:
                    continue
                workspace = await session.get(Workspace, workspace_id)
                originals = streams.originals.get(workspace.industry_template)
                # Holding the lock, no order can be checked while the others move.
                async with streams.stream(slug).lock:
                    if await _move(session, workspace, stored, originals, now):
                        await session.commit()
                        return slug
        except Exception:
            logger.exception("The week of %s could not be moved", slug)
    return None


async def _move(
    session: AsyncSession, workspace: Workspace, stored: DemoSeed, originals: int | None, now: datetime
) -> bool:
    seeded = uuid.UUID(stored.state["last_order"])
    newest_seeded = await session.scalar(select(StreamDecision.created_at).where(StreamDecision.id == seeded))
    if newest_seeded is None or now - utc(newest_seeded) <= timedelta(days=1):
        return False
    open_run = select(WorkflowRun.id).where(
        WorkflowRun.workspace_id == workspace.id, WorkflowRun.status.in_(("running", "needs_you"))
    )
    if not await is_idle(session, workspace, now) or await session.scalar(open_run.limit(1)):
        return False
    # Cheap, before everything is loaded: an order, or anything done to one, within a day rules a move out.
    for newest in (
        select(func.max(StreamDecision.created_at)).where(StreamDecision.workspace_id == workspace.id),
        select(func.max(Activity.created_at)).where(
            Activity.workspace_id == workspace.id, Activity.decision_id.is_not(None)
        ),
    ):
        at = await session.scalar(newest)
        if at and now - utc(at) < timedelta(days=1):
            return False
    # Moved orders are recent again, so the cap has to apply before the move.
    if originals:
        await drop_old(session, workspace, originals, now, moving=True)
    orders = list(
        await session.scalars(select(StreamDecision).where(StreamDecision.workspace_id == workspace.id))
    )
    belongs = await belongings(session, workspace, orders)
    moving = [
        (row, name)
        for order in orders
        for row, name in [(order, "created_at"), *belongs[order.id]]
        if getattr(row, name)
    ]
    # Whole days, so each hour keeps its orders; counted from the latest of all, so nothing is in the future.
    days = (now - max(utc(getattr(row, name)) for row, name in moving)).days
    if days < 1:
        return False
    for row, name in moving:
        setattr(row, name, utc(getattr(row, name)) + timedelta(days=days))
    # Kept so that what a person has seen is not unread again (`activity.notifications`).
    stored.state = stored.state | {"moves": [*stored.state.get("moves", []), [now.isoformat(), days]]}
    return True


async def belongings(
    session: AsyncSession, workspace: Workspace, orders: list[StreamDecision]
) -> dict[uuid.UUID, list[tuple[object, str]]]:
    """For each order, every (row, time column) that moves with it, its own `created_at` aside."""
    ids = {order.id for order in orders}
    found: dict[uuid.UUID, list[tuple[object, str]]] = defaultdict(list)
    for order in orders:
        found[order.id].append((order, "acted_at"))

    def take(order_id: uuid.UUID, row: object, *names: str) -> None:
        found[order_id] += [(row, name) for name in names]

    async def rows(table: type, *wanted: object) -> list:
        return list(await session.scalars(select(table).where(table.workspace_id == workspace.id, *wanted)))

    for delivery in await rows(Delivery):
        take(delivery.decision_id, delivery, "created_at", "updated_at")

    # A trace of one order's request (checking, approving, correcting) is that order's.
    traces = {order.trace_id: order.id for order in reversed(orders) if order.trace_id}
    for line in await rows(Activity, Activity.decision_id.is_not(None)):
        if line.decision_id in ids:
            take(line.decision_id, line, "created_at")
            if line.trace_id:
                traces.setdefault(line.trace_id, line.decision_id)
    # A workflow run that answered many orders belongs to none of them.
    for run in await rows(WorkflowRun):
        traces.pop(run.trace_id, None)
    # A request with no steps of its own, such as a decline, is stored without its business. Found by
    # subqueries: one bound value per order is more than a database takes.
    mine = workspace.id
    spans = select(Span).where(
        or_(
            Span.workspace_id == mine,
            Span.trace_id.in_(select(StreamDecision.trace_id).where(StreamDecision.workspace_id == mine)),
            Span.trace_id.in_(
                select(Activity.trace_id).where(
                    Activity.workspace_id == mine, Activity.decision_id.is_not(None)
                )
            ),
        )
    )
    for span in await session.scalars(spans):
        order_id = span.decision_id if span.decision_id in ids else traces.get(span.trace_id)
        if order_id:
            take(order_id, span, "created_at", "started_at")

    # A practice order holds the latest fix started on the order of that name.
    started = {order.external_row_id: order.id for order in orders if order.executed_action}
    for practice in await rows(PracticeOrder):
        if practice.external_row_id in started:
            take(started[practice.external_row_id], practice, "created_at", "updated_at")

    # A correction keeps no order id: it is the one a person answered with these values and this answer.
    answered = defaultdict(list)
    for order in orders:
        if order.ground_truth_label:
            answered[json.dumps(order.masked_payload, sort_keys=True), order.ground_truth_label].append(
                order.id
            )
    corrections = await rows(AnchorRow, AnchorRow.source.in_(CORRECTIONS))
    for anchor in sorted(corrections, key=lambda a: (utc(a.created_at), a.id)):
        same = answered[json.dumps(anchor.row_payload, sort_keys=True), anchor.assigned_label]
        if same:
            take(same.pop(0), anchor, "created_at")
    return found
