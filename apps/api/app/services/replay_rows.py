"""A demo's replay never runs out: when it does, the template's replay rows come again under new order names.

The first `originals` positions are the template's own rows; all later ones were added here.
"""

import re
import uuid
from collections.abc import Collection
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from app.models.entities import (
    Activity,
    Delivery,
    PracticeOrder,
    Span,
    StreamDecision,
    WorkflowRun,
    Workspace,
    WorkspaceRow,
)
from app.services.access import is_public
from app.services.activity import seeded_until
from app.services.connectors import practice_orders

# Replay rows a demo keeps before its oldest orders from before the week go.
MAX_ROWS = 2000
# Orders beside the seed's: above this many the oldest go whatever their age, in a public demo and in a
# team's own copy.
CEILING_ROWS = 1000
OWN_CEILING_ROWS = 10_000
# Orders removed at once: each is a bound value of the statements that remove it.
BATCH = 1000
KEPT = timedelta(days=7)


def _stream(workspace: Workspace) -> tuple:
    return (WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == "stream")


async def add_round(session: AsyncSession, workspace: Workspace, originals: int) -> bool:
    """The template's rows once more: same values, the next order numbers. False when there are none."""
    mine = _stream(workspace)
    first = list(
        await session.scalars(
            select(WorkspaceRow)
            .where(*mine, WorkspaceRow.position < originals)
            .order_by(WorkspaceRow.position)
        )
    )
    if not first:
        return False
    start = await session.scalar(select(func.max(WorkspaceRow.position)).where(*mine)) + 1
    for position, row in enumerate(first, start):
        name = f"{re.sub(r'[0-9]+$', '', row.external_row_id)}{position + 1:03d}"
        session.add(
            WorkspaceRow(
                workspace_id=workspace.id,
                split="stream",
                position=position,
                external_row_id=name,
                # The order's name is also a column of the order.
                masked_payload={
                    column: name if value == row.external_row_id else value
                    for column, value in row.masked_payload.items()
                },
                ground_truth_label=row.ground_truth_label,
                ground_truth_amount=row.ground_truth_amount,
                is_zero_day=False,
                evidence_image=row.evidence_image,
            )
        )
    await session.flush()
    return True


async def drop_old(session: AsyncSession, workspace: Workspace, originals: int, now: datetime) -> None:
    """Keeps a demo bounded; the orders of the seed stay. At most `BATCH` orders go at once.

    Above the ceiling of orders beside the seed, the oldest of those go whatever their age. Else, above
    `MAX_ROWS` replay rows, the oldest from before the last seven days go.
    """
    mine = StreamDecision.workspace_id == workspace.id
    seeded = (await seeded_until(session)).get(workspace.id)
    beside = [mine] if seeded is None else [mine, StreamDecision.created_at > seeded]
    ceiling = CEILING_ROWS if is_public(workspace) else OWN_CEILING_ROWS
    excess = await session.scalar(select(func.count(StreamDecision.id)).where(*beside)) - ceiling
    old = beside
    if excess <= 0:
        excess = await session.scalar(select(func.count()).where(*_stream(workspace))) - MAX_ROWS
        old = [mine, StreamDecision.created_at < now.astimezone(UTC) - KEPT]
        if seeded:
            # The week is moved as long as the newest seeded order is there.
            old.append(StreamDecision.created_at != seeded)
    if excess <= 0:
        return
    oldest = select(StreamDecision.id).where(*old).order_by(StreamDecision.created_at)
    found = list(await session.scalars(oldest.limit(min(excess, BATCH))))
    await remove_orders(session, workspace, originals, StreamDecision.id.in_(found))


async def back_to_seed(
    session: AsyncSession,
    workspace: Workspace,
    originals: int,
    seeded: datetime,
    strangers_only: bool = False,
) -> int:
    """Removes what was added since the seed, whose newest order was made at `seeded`, `BATCH` orders at a
    time, with the added replay rows nobody's order needs. With `strangers_only`, only the orders whose name
    is none of the business's own rows. Returns how many orders went. The caller commits, and has the replay
    work out its position again.
    """
    since = [StreamDecision.workspace_id == workspace.id, StreamDecision.created_at > seeded]
    if strangers_only:
        own = select(WorkspaceRow.external_row_id).where(WorkspaceRow.workspace_id == workspace.id)
        since.append(StreamDecision.external_row_id.not_in(own))
    gone = 0
    while found := list(await session.scalars(select(StreamDecision.id).where(*since).limit(BATCH))):
        await remove_history(session, workspace, StreamDecision.id.in_(found))
        await remove_orders(session, workspace, originals, StreamDecision.id.in_(found))
        gone += len(found)
    if not strangers_only:
        # The rounds added after the seed's last one, which no order has used yet.
        kept = select(StreamDecision.external_row_id).where(StreamDecision.workspace_id == workspace.id)
        await session.execute(
            delete(WorkspaceRow).where(
                *_stream(workspace),
                WorkspaceRow.position >= originals,
                WorkspaceRow.external_row_id.not_in(kept),
            )
        )
    return gone


async def remove_history(
    session: AsyncSession,
    workspace: Workspace,
    which: ColumnElement[bool],
    keep: Collection[uuid.UUID] | None = None,
) -> None:
    """Removes the record lines, steps and practice orders of these orders. Only for going back to the seed: a
    trimmed order keeps its history, which says who approved it. Today's model calls stay: the daily limits
    are counted from them.

    With `keep`, the orders stay: so do these record lines, the steps of their runs and of each order's own
    first check. Without it, `remove_orders` takes the orders next."""
    mine = StreamDecision.workspace_id == workspace.id
    found = (
        await session.execute(
            select(StreamDecision.id, StreamDecision.external_row_id, StreamDecision.trace_id).where(
                mine, which
            )
        )
    ).all()
    ids, names = [row.id for row in found], [row.external_row_id for row in found]
    lines = (
        await session.execute(select(Activity.id, Activity.trace_id).where(Activity.decision_id.in_(ids)))
    ).all()
    traces = {
        trace for trace in [*(row.trace_id for row in found), *(line.trace_id for line in lines)] if trace
    }
    stay = []
    if keep is not None:
        kept = set(keep)
        stay = [row.trace_id for row in found] + [line.trace_id for line in lines if line.id in kept]
    # A workflow run that answered many orders belongs to none of them.
    runs = select(WorkflowRun.trace_id).where(WorkflowRun.workspace_id == workspace.id)
    midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    await session.execute(
        delete(Span).where(
            or_(Span.decision_id.in_(ids), Span.trace_id.in_(traces) & Span.trace_id.not_in(runs)),
            Span.trace_id.not_in([trace for trace in stay if trace]),
            ~((Span.name == "ai_call") & (Span.started_at >= midnight)),
        )
    )
    await session.execute(
        delete(Activity).where(Activity.decision_id.in_(ids), Activity.id.not_in(keep or ()))
    )
    # A practice order is shared by the orders of one name. It keeps what was sent for those that stay.
    sent = await session.execute(
        select(Delivery.payload)
        .join(StreamDecision, StreamDecision.id == Delivery.decision_id)
        .where(
            mine,
            StreamDecision.id.not_in(ids),
            StreamDecision.external_row_id.in_(names),
            Delivery.app == practice_orders.APP,
            Delivery.status == "sent",
        )
        .order_by(Delivery.updated_at, Delivery.id)
    )
    changes: dict[str, dict[str, Any]] = {}
    for payload in sent.scalars():
        changes[payload["order"]] = changes.get(payload["order"], {}) | payload["changes"]
    for practice in await session.scalars(
        select(PracticeOrder).where(
            PracticeOrder.workspace_id == workspace.id, PracticeOrder.external_row_id.in_(names)
        )
    ):
        if practice.external_row_id in changes:
            practice.changes = changes[practice.external_row_id]
        else:
            await session.delete(practice)


async def remove_orders(
    session: AsyncSession, workspace: Workspace, originals: int, which: ColumnElement[bool]
) -> None:
    """Removes these orders with their deliveries and added replay rows. Deliveries go first."""
    found = (
        await session.execute(
            select(StreamDecision.id, StreamDecision.external_row_id).where(
                StreamDecision.workspace_id == workspace.id, which
            )
        )
    ).all()
    if not found:
        return
    ids, names = [row.id for row in found], [row.external_row_id for row in found]
    await session.execute(delete(Delivery).where(Delivery.decision_id.in_(ids)))
    await session.execute(delete(StreamDecision).where(StreamDecision.id.in_(ids)))
    await session.execute(
        delete(WorkspaceRow).where(
            *_stream(workspace), WorkspaceRow.position >= originals, WorkspaceRow.external_row_id.in_(names)
        )
    )


async def drop_added(session: AsyncSession, workspace: Workspace, originals: int) -> None:
    await session.execute(delete(WorkspaceRow).where(*_stream(workspace), WorkspaceRow.position >= originals))
