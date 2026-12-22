"""A demo's replay never runs out: when it does, the template's replay rows come again under new order names.

The first `originals` positions are the template's own rows; all later ones were added here.
"""

import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Delivery, StreamDecision, Workspace, WorkspaceRow
from app.services.activity import seeded_until

# Replay rows a demo keeps before its oldest orders from before the week go.
MAX_ROWS = 2000
# Above this many, the oldest visitors' orders go whatever their age.
CEILING_ROWS = 10_000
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


async def drop_old(
    session: AsyncSession, workspace: Workspace, originals: int, now: datetime, moving: bool = False
) -> None:
    """Above `MAX_ROWS`, the oldest orders from before the last seven days go, with their added rows.

    Above `CEILING_ROWS`, and above `MAX_ROWS` when the week is about to be `moving`, age does not count and
    the orders of the seed stay. At most `BATCH` go at once.
    """
    rows = await session.scalar(select(func.count()).where(*_stream(workspace)))
    if rows <= MAX_ROWS:
        return
    seeded = (await seeded_until(session)).get(workspace.id)
    old = select(StreamDecision.id, StreamDecision.external_row_id).where(
        StreamDecision.workspace_id == workspace.id
    )
    if moving or rows > CEILING_ROWS:
        excess = rows - (MAX_ROWS if moving else CEILING_ROWS)
        if seeded:
            old = old.where(StreamDecision.created_at > seeded)
    else:
        excess = rows - MAX_ROWS
        old = old.where(StreamDecision.created_at < now.astimezone(UTC) - KEPT)
        if seeded:
            # The week is moved as long as the newest seeded order is there.
            old = old.where(StreamDecision.created_at != seeded)
    found = (await session.execute(old.order_by(StreamDecision.created_at).limit(min(excess, BATCH)))).all()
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
