"""The full record: one line for everything that was done, written in the same transaction as the change.

Also who may read a line or a timed step (`visible`), and the live `activity_added` event sent after a commit.
"""

import asyncio
import csv
import io
import json
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import ColumnElement, Select, and_, event, func, inspect, or_, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.models.entities import Activity, Span, StreamDecision, User, Workspace
from app.schemas.record import (
    NOTIFY_KINDS,
    ActivityKind,
    ActivityOut,
    ActivityPage,
    Actor,
    NotificationList,
)
from app.services.access import Viewer

NOTIFICATIONS = 50
# shortcut: the CSV stops at the newest 10,000 lines; stream it in pages if a record outgrows that.
CSV_LINES = 10_000
# Lines read between two turns of the event loop.
CSV_CHUNK = 500
# The only lines without a business or a team that visitors may read; also sent to every open stream.
FOR_EVERYONE = ("part_down", "part_up", "recovery_drill")
logger = logging.getLogger(__name__)


def utc(moment: datetime) -> datetime:
    """SQLite gives back times without a zone; every stored time is UTC."""
    return moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment.astimezone(UTC)


def record(
    session: AsyncSession,
    kind: ActivityKind,
    actor: Viewer,
    workspace: Workspace | None = None,
    decision: StreamDecision | None = None,
    trace_id: str | None = None,
    **details: Any,
) -> Activity:
    """`details` hold figures and stored names, never sentences, messages, addresses or contents of a row."""
    line = Activity(
        id=uuid.uuid4(),
        created_at=datetime.now(UTC),
        workspace_id=workspace.id if workspace else None,
        team_id=actor.team.id if actor.team else (workspace.owner_team_id if workspace else None),
        decision_id=decision.id if decision else None,
        trace_id=trace_id,
        actor_kind=actor.kind,
        user_id=actor.user.id if actor.user else None,
        kind=kind,
        details=details,
    )
    session.add(line)
    session.info.setdefault("lines", []).append((line, workspace.slug if workspace else None))
    return line


def announce_on(sessions: async_sessionmaker[AsyncSession], streams: Any) -> None:
    """Lines committed by these sessions are sent to `streams` (a StreamManager)."""
    sessions.configure(info={"streams": streams})


@event.listens_for(Session, "after_commit")
def _announce(session: Session) -> None:
    if session.in_nested_transaction():
        return
    lines = session.info.pop("lines", [])
    streams = session.info.get("streams")
    if streams is None:
        return
    for line, slug in lines:
        if not inspect(line).persistent or (slug is None and line.kind not in FOR_EVERYONE):
            continue
        try:
            out = _out(line, slug, Actor(kind=line.actor_kind))
            streams.publish(slug, "activity_added", out)
        except Exception:
            logger.exception("A committed activity line could not be sent to the live streams")


def visible(viewer: Viewer, table: type[Activity] | type[Span]) -> ColumnElement[bool]:
    """The rows of `table` this viewer may read: businesses they can see, their team's lines, and the health of parts.

    The SQL form of `access.can_see`.
    """
    if viewer.kind == "system":
        return true()
    theirs = [and_(Workspace.owner_team_id.is_(None), Workspace.owner_guest_hash.is_(None))]
    if viewer.team:
        theirs.append(Workspace.owner_team_id == viewer.team.id)
    if viewer.guest_hash:
        theirs.append(Workspace.owner_guest_hash == viewer.guest_hash)
    businesses = table.workspace_id.in_(select(Workspace.id).where(or_(*theirs)))
    if table is Span:
        return or_(businesses, and_(Span.workspace_id.is_(None), Span.decision_id.is_(None)))
    rows = [businesses, and_(Activity.kind.in_(FOR_EVERYONE), Activity.workspace_id.is_(None))]
    if viewer.team:
        rows.append(Activity.team_id == viewer.team.id)
    return or_(*rows)


def _out(line: Activity, slug: str | None, actor: Actor) -> ActivityOut:
    return ActivityOut(
        id=line.id,
        created_at=utc(line.created_at),
        kind=line.kind,
        actor=actor,
        workspace_slug=slug,
        decision_id=line.decision_id,
        trace_id=line.trace_id,
        details=line.details,
    )


def _matching(
    query: Select,
    viewer: Viewer,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
) -> Select:
    query = query.where(visible(viewer, Activity))
    if workspace:
        query = query.where(Activity.workspace_id == workspace.id)
    if kinds is not None:
        query = query.where(Activity.kind.in_(kinds))
    if before:
        query = query.where(Activity.created_at < utc(before))
    return query


def _newest(
    viewer: Viewer,
    limit: int,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
) -> Select:
    query = (
        select(Activity, Workspace.slug, User)
        .outerjoin(Workspace, Workspace.id == Activity.workspace_id)
        .outerjoin(User, User.id == Activity.user_id)
        .order_by(Activity.created_at.desc(), Activity.id.desc())
        .limit(limit)
    )
    return _matching(query, viewer, workspace, kinds, before)


def _seen_by(viewer: Viewer, line: Activity, slug: str | None, user: User | None) -> ActivityOut:
    """A name is given only for a member of the viewer's own team."""
    actor = Actor(
        kind=line.actor_kind,
        name=user.name if user and viewer.team and user.team_id == viewer.team.id else None,
        is_you=viewer.user is not None and line.user_id == viewer.user.id,
    )
    return _out(line, slug, actor)


async def lines(
    session: AsyncSession,
    viewer: Viewer,
    limit: int,
    workspace: Workspace | None = None,
    kinds: tuple[str, ...] | None = None,
    before: datetime | None = None,
) -> list[ActivityOut]:
    """Newest first."""
    found = await session.execute(_newest(viewer, limit, workspace, kinds, before))
    return [_seen_by(viewer, *row) for row in found]


async def page(
    session: AsyncSession,
    viewer: Viewer,
    limit: int,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
) -> ActivityPage:
    items = await lines(session, viewer, limit + 1, workspace, kinds, before)
    more = len(items) > limit
    items = items[:limit]
    return ActivityPage(items=items, next_before=items[-1].created_at if more else None)


def _cell(value: object) -> str:
    """A spreadsheet must not read a cell as a formula."""
    text = "" if value is None else str(value)
    return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t")) else text


async def as_csv(
    session: AsyncSession,
    viewer: Viewer,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["time", "kind", "who", "name", "business", "order", "trace", "details"])
    query = _newest(viewer, CSV_LINES, workspace, kinds, before)
    result = await session.stream(query.execution_options(yield_per=CSV_CHUNK))
    async for chunk in result.partitions():
        for row in chunk:
            item = _seen_by(viewer, *row)
            cells = [
                item.created_at.isoformat(),
                item.kind,
                item.actor.kind,
                item.actor.name,
                item.workspace_slug,
                item.decision_id,
                item.trace_id,
                json.dumps(item.details),
            ]
            writer.writerow([_cell(cell) for cell in cells])
        await asyncio.sleep(0)
    return out.getvalue()


async def notifications(session: AsyncSession, viewer: Viewer, since: datetime | None) -> NotificationList:
    """A member's unread lines are counted from their stored mark; a guest's from `since`."""
    seen_at = viewer.user.notifications_seen_at if viewer.user else since
    seen_at = utc(seen_at) if seen_at else None
    muted = viewer.user.muted_kinds if viewer.user else []
    kinds = tuple(kind for kind in NOTIFY_KINDS if kind not in muted)
    unread = _matching(select(func.count()).select_from(Activity), viewer, None, kinds, None)
    if seen_at:
        unread = unread.where(Activity.created_at > seen_at)
    return NotificationList(
        items=await lines(session, viewer, NOTIFICATIONS, kinds=kinds),
        unread=await session.scalar(unread),
        seen_at=seen_at,
    )


async def mark_seen(session: AsyncSession, viewer: Viewer) -> NotificationList:
    """Stores a member's mark. A guest keeps the returned `seen_at` in their browser."""
    now = datetime.now(UTC)
    if viewer.user:
        await session.execute(update(User).where(User.id == viewer.user.id).values(notifications_seen_at=now))
        await session.commit()
        viewer.user.notifications_seen_at = now
    return await notifications(session, viewer, now)
