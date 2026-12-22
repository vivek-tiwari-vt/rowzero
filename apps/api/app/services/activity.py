"""The full record: one line for everything that was done, written in the same transaction as the change.

Also who may read a line or a timed step (`visible`), and the live `activity_added` event sent after a commit.
"""

import asyncio
import csv
import io
import json
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Select,
    and_,
    case,
    event,
    false,
    func,
    inspect,
    literal,
    or_,
    select,
    true,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

from app.models.entities import (
    Activity,
    DemoSeed,
    OwnAi,
    Span,
    StreamDecision,
    User,
    WorkflowRun,
    Workspace,
)
from app.schemas.record import (
    NOTIFY_KINDS,
    ActivityKind,
    ActivityOut,
    ActivityPage,
    Actor,
    NotificationList,
)
from app.services.access import Viewer, is_public
from app.services.profiler import ID_VALUE

NOTIFICATIONS = 50
# shortcut: the CSV stops at the newest 10,000 lines; stream it in pages if a record outgrows that.
CSV_LINES = 10_000
# Lines read between two turns of the event loop.
CSV_CHUNK = 500
# The only lines without a business or a team that visitors may read; also sent to every open stream.
FOR_EVERYONE = ("part_down", "part_up", "recovery_drill")
ORDER_ID_CHARS = 40
# The ids of the seeded demo orders. A public record is kept for good, so only these are stored from a demo.
DEMO_ORDER_ID = r"[A-Z]{3}-S\d{3,7}"
# A seed answers its orders within this long of scoring them.
LONGEST_LAG = timedelta(hours=1)
logger = logging.getLogger(__name__)


def utc(moment: datetime) -> datetime:
    """SQLite gives back times without a zone; every stored time is UTC."""
    return moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment.astimezone(UTC)


async def seeded_until(session: AsyncSession) -> dict[uuid.UUID, datetime]:
    """For each seeded demo, when the newest order of its seed was scored. Later orders are visitors'."""
    found = {}
    for workspace_id, state in (await session.execute(select(DemoSeed.workspace_id, DemoSeed.state))).all():
        if last := state.get("last_order"):
            query = select(StreamDecision.created_at).where(StreamDecision.id == uuid.UUID(last))
            if at := await session.scalar(query):
                found[workspace_id] = utc(at)
    return found


def order_reference(decision: StreamDecision) -> str:
    """How a message names an order. The id is what a visitor or a file gave, so anything that is not
    shaped like an id is replaced by a reference of our own."""
    order = decision.external_row_id
    if len(order) <= ORDER_ID_CHARS and re.fullmatch(ID_VALUE, order):
        return order
    return f"ref-{decision.id.hex[:12]}"


def _named(workspace: Workspace | None, decision: StreamDecision | None, details: dict) -> dict[str, Any]:
    """The columns a line is found by: the order's id, and the words a search matches."""
    order, words = None, []
    if decision:
        order = order_reference(decision)
        if workspace and is_public(workspace) and not re.fullmatch(DEMO_ORDER_ID, order):
            order = f"ref-{decision.id.hex[:12]}"
        action = decision.executed_action or decision.recommended_action
        changes = action["changes"] if action else {}
        words = [order, decision.predicted_class, *(str(part) for pair in changes.items() for part in pair)]
    elif isinstance(details.get("problem"), str):
        words = [details["problem"]]
    return {"external_row_id": order, "words": " ".join(words).lower().replace("_", " ") or None}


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
        **_named(workspace, decision, details),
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

    def theirs(owned: type[Workspace] | type[OwnAi]) -> ColumnElement[bool]:
        ways = [and_(owned.owner_team_id.is_(None), owned.owner_guest_hash.is_(None))]
        if viewer.team:
            ways.append(owned.owner_team_id == viewer.team.id)
        if viewer.guest_hash:
            ways.append(owned.owner_guest_hash == viewer.guest_hash)
        return or_(*ways)

    businesses = table.workspace_id.in_(select(Workspace.id).where(theirs(Workspace)))
    if table is Span:
        # A run of an own AI is its owner's, also inside a public demo.
        private = select(WorkflowRun.trace_id).where(
            WorkflowRun.own_ai_id.is_not(None),
            WorkflowRun.own_ai_id.not_in(select(OwnAi.id).where(theirs(OwnAi))),
        )
        return and_(
            or_(businesses, and_(Span.workspace_id.is_(None), Span.decision_id.is_(None))),
            Span.trace_id.not_in(private),
        )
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
        external_row_id=line.external_row_id,
        trace_id=line.trace_id,
        details=line.details,
    )


def _found(needle: str) -> ColumnElement[bool]:
    """A search in a line's words, or for the order people call by this number: 5 is row-5 and CHK-S005.

    One character alone would be in almost every line, so it only finds a number."""
    ways = [Activity.words.contains(needle, autoescape=True)] if len(needle) > 1 else []
    if re.fullmatch(r"[0-9]{1,9}", needle):
        number = int(needle)
        ways += [Activity.external_row_id.in_((f"row-{number}", f"api-{number}"))]
        ways += [Activity.external_row_id.like(f"%-{letter}{number:03d}") for letter in "AVSH"]
    return or_(false(), *ways)


def _matching(
    query: Select,
    viewer: Viewer,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
    q: str | None = None,
) -> Select:
    query = query.where(visible(viewer, Activity))
    needle = " ".join((q or "").lower().replace("_", " ").split())
    if needle:
        query = query.where(_found(needle))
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
    q: str | None = None,
) -> Select:
    query = (
        select(Activity, Workspace.slug, User)
        .outerjoin(Workspace, Workspace.id == Activity.workspace_id)
        .outerjoin(User, User.id == Activity.user_id)
        .order_by(Activity.created_at.desc(), Activity.id.desc())
        .limit(limit)
    )
    return _matching(query, viewer, workspace, kinds, before, q)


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
    q: str | None = None,
) -> list[ActivityOut]:
    """Newest first. `q` matches the order id, the problem and the fix of a line."""
    found = await session.execute(_newest(viewer, limit, workspace, kinds, before, q))
    return [_seen_by(viewer, *row) for row in found]


async def page(
    session: AsyncSession,
    viewer: Viewer,
    limit: int,
    workspace: Workspace | None,
    kinds: tuple[str, ...] | None,
    before: datetime | None,
    q: str | None = None,
) -> ActivityPage:
    items = await lines(session, viewer, limit + 1, workspace, kinds, before, q)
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
    q: str | None = None,
) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["time", "kind", "who", "name", "business", "order", "decision", "trace", "details"])
    query = _newest(viewer, CSV_LINES, workspace, kinds, before, q)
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
                item.external_row_id,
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
        unread = unread.where(Activity.created_at > await _seen_after_moves(session, seen_at))
    return NotificationList(
        items=await lines(session, viewer, NOTIFICATIONS, kinds=kinds),
        unread=await session.scalar(unread),
        seen_at=seen_at,
    )


async def _seen_after_moves(session: AsyncSession, seen_at: datetime) -> ColumnElement[datetime]:
    """`seen_at` for each line: in a demo whose week was moved, the lines of its orders have moved with it,
    and what was seen then is still seen."""
    kind = Activity.created_at.type
    moved = []
    for workspace_id, state in (await session.execute(select(DemoSeed.workspace_id, DemoSeed.state))).all():
        since = seen_at
        for at, days in state.get("moves", []):
            # After a move every moved line is at or before the time of the move.
            if since < (moved_at := datetime.fromisoformat(at)):
                since = min(since + timedelta(days=days), moved_at)
        if since != seen_at:
            of_orders = and_(Activity.workspace_id == workspace_id, Activity.decision_id.is_not(None))
            moved.append((of_orders, literal(since, kind)))
    return case(*moved, else_=literal(seen_at, kind)) if moved else literal(seen_at, kind)


async def mark_seen(session: AsyncSession, viewer: Viewer) -> NotificationList:
    """Stores a member's mark. A guest keeps the returned `seen_at` in their browser."""
    now = datetime.now(UTC)
    if viewer.user:
        await session.execute(update(User).where(User.id == viewer.user.id).values(notifications_seen_at=now))
        await session.commit()
        viewer.user.notifications_seen_at = now
    return await notifications(session, viewer, now)
