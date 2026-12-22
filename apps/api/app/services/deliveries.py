"""Messages about started fixes: queued with the decision, sent after the commit.

A delivery is claimed as `unsure` before it is sent, so a send that is cut off or times out stays `unsure`
and is never sent again by itself. Sends to outside apps run in the background, one at a time: no caller
waits for them.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.orm.exc import StaleDataError

from app.models.entities import ConnectedApp, Delivery, OutsideCall, StreamDecision, Workspace
from app.schemas.apps import DeliveryOut, Message
from app.services.access import SYSTEM, Viewer
from app.services.activity import order_reference, record, utc
from app.services.connectors import (
    SENDERS,
    TOOLS,
    Fix,
    Refused,
    Unclear,
    Withheld,
    outside,
    state_of,
)
from app.services.tracing import describe, recorder
from app.services.workspaces import Conflict

WAITS_S = (1, 4, 16)
logger = logging.getLogger(__name__)


def fix_of(decision: StreamDecision, workspace: Workspace) -> Fix | None:
    """The fix that was chosen for an order, else the recommended one."""
    action = decision.executed_action or decision.recommended_action
    if action is None:
        return None
    return Fix(
        business=workspace.slug,
        order=order_reference(decision),
        problem=decision.predicted_class,
        changes=action["changes"],
        cost_usd=action["total_cost_usd"],
        at_stake_usd=decision.value_at_risk_usd,
        worth_usd=action["delta_ev_usd"],
    )


async def messages(
    session: AsyncSession,
    decision: StreamDecision,
    workspace: Workspace,
    on: dict[str, bool],
    now: datetime,
) -> list[Message]:
    """`on` is what `switched` answered."""
    fix = fix_of(decision, workspace)
    if fix is None:
        return []
    withheld_why = None
    if any(outside.is_set_up(name, workspace) for name in TOOLS):
        try:
            await outside.line_of(session, decision, workspace)
        except Withheld as withheld:
            withheld_why = str(withheld)
    out = []
    for name, app in SENDERS.items():
        title, body = app.message(fix)
        state, detail = state_of(name, workspace)
        why = detail if state in ("needs_key", "failing") else None
        if name in TOOLS and outside.is_set_up(name, workspace):
            # The full limit: this is asked before a person's click.
            why = withheld_why or await outside.over_limit(session, name, False, now) or why
        if state == "ready" and not on[name]:
            state = "off"
        out.append(Message(app=name, state=state, title=title, body=body, why=why))
    return out


async def switched(session: AsyncSession, workspace: Workspace) -> dict[str, bool]:
    """Whether each app is on for this business: its stored switch, else the app's default."""
    stored = await session.execute(
        select(ConnectedApp.app, ConnectedApp.is_on).where(ConnectedApp.workspace_id == workspace.id)
    )
    return {name: app.DEFAULT_ON for name, app in SENDERS.items()} | dict(stored.all())


async def queue(
    session: AsyncSession, actor: Viewer, workspace: Workspace, decision: StreamDecision
) -> list[uuid.UUID]:
    """One delivery for each app that is on, in the caller's transaction. Returns the ids to send after it."""
    fix = fix_of(decision, workspace)
    waiting = []
    for name, is_on in (await switched(session, workspace)).items():
        if not is_on:
            continue
        app = SENDERS[name]
        title, body = app.message(fix)
        delivery = Delivery(
            id=uuid.uuid4(),
            workspace_id=workspace.id,
            decision_id=decision.id,
            app=name,
            title=title,
            body=body,
            payload={
                "order": fix.order,
                "changes": fix.changes,
                # Only this knows it: a fix that a workflow starts alone is stored as "approved".
                "by_itself": decision.execution_status == "auto_executed" or actor is SYSTEM,
            },
            status="waiting" if name not in TOOLS or outside.is_set_up(name, workspace) else "not_connected",
        )
        session.add(delivery)
        if delivery.status == "waiting":
            waiting.append(delivery.id)
        else:
            record(session, "delivery_not_connected", actor, workspace, decision, app=name)
    return waiting


def delivery_out(delivery: Delivery, order: str) -> DeliveryOut:
    fields = {
        name: getattr(delivery, name)
        for name in DeliveryOut.model_fields
        if name not in ("external_row_id", "created_at", "updated_at")
    }
    return DeliveryOut(
        **fields,
        external_row_id=order,
        created_at=utc(delivery.created_at),
        updated_at=utc(delivery.updated_at),
    )


async def reopen(session: AsyncSession, delivery: Delivery) -> None:
    """A person's "send it again" for a delivery that was not sent or whose outcome is not known."""
    payload = {key: value for key, value in delivery.payload.items() if key != "by_itself"}
    reopened = await session.execute(
        update(Delivery)
        .where(Delivery.id == delivery.id, Delivery.status.in_(("failed", "unsure", "not_sent")))
        .values(status="waiting", attempts=0, last_error=None, payload=payload)
    )
    if not reopened.rowcount:
        raise Conflict("Only a delivery that was not sent, or whose outcome is not known, can be sent again.")


async def waiting_of(session: AsyncSession, workspace: Workspace) -> list[uuid.UUID]:
    return list(
        await session.scalars(
            select(Delivery.id).where(Delivery.workspace_id == workspace.id, Delivery.status == "waiting")
        )
    )


class Sender:
    """Sends waiting deliveries. A refused one is tried again after 1, 4 and 16 s, then left as failed.

    The practice orders are tried at once; an outside app only in the background (`tasks`, by delivery id).
    `beat` is for the heartbeat: it sends what a crash or a restart left behind.
    """

    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], Awaitable[object]] = asyncio.sleep,
    ) -> None:
        self.sessions = sessions
        self.clock = clock
        self.sleep = sleep
        self.tasks: dict[uuid.UUID, asyncio.Task] = {}
        # shortcut: one API process; count in the database under a lock when there are two.
        self.one_outside = asyncio.Lock()

    async def send(self, ids: list[uuid.UUID]) -> None:
        """One try now for each practice order; everything else runs in the background."""
        async with self.sessions() as session:
            found = await session.execute(select(Delivery.id, Delivery.app).where(Delivery.id.in_(ids)))
            apps = dict(found.all())
        for delivery_id in ids:
            app = apps.get(delivery_id)
            if app in TOOLS:
                self._start(delivery_id, app)
            elif wait := await self.attempt(delivery_id, self.clock()):
                self._start(delivery_id, app, wait)

    def _start(self, delivery_id: uuid.UUID, app: str, wait: float = 0) -> None:
        if delivery_id not in self.tasks:
            task = asyncio.create_task(self._later(delivery_id, app, wait))
            self.tasks[delivery_id] = task
            task.add_done_callback(lambda _: self.tasks.pop(delivery_id, None))

    async def _later(self, delivery_id: uuid.UUID, app: str, wait: float | None) -> None:
        while wait is not None:
            if wait:
                await self.sleep(wait)
            if app in TOOLS:
                # Before the claim, or a message still here would show as "may have arrived".
                await outside.checked.wait()
            async with self.one_outside if app in TOOLS else nullcontext():
                wait = await self.attempt(delivery_id, self.clock())

    async def attempt(self, delivery_id: uuid.UUID, now: datetime) -> float | None:
        """Tries once, unless the business is stopped or someone else has it. Returns the wait before the next try."""
        stopped = select(Workspace.id).where(Workspace.is_stopped)
        async with self.sessions() as session:
            claimed = await session.execute(
                update(Delivery)
                .where(
                    Delivery.id == delivery_id,
                    Delivery.status == "waiting",
                    Delivery.workspace_id.not_in(stopped),
                )
                .values(status="unsure", attempts=Delivery.attempts + 1, updated_at=now)
            )
            await session.commit()
            if not claimed.rowcount:
                return None
            delivery = await session.get(Delivery, delivery_id)
            if delivery is None:  # the replay was reset or the business removed meanwhile
                return None
            app, attempts, error, url = delivery.app, delivery.attempts, None, None
            try:
                workspace = await session.get(Workspace, delivery.workspace_id)
                if not (await switched(session, workspace))[app]:
                    status, error = "failed", "The app was switched off before this was sent."
                elif app in TOOLS:
                    url = await self._send_outside(session, delivery, workspace, now)
                    status = "sent"
                else:
                    url = await SENDERS[app].send(session, delivery)
                    status = "sent"
            except Withheld as withheld:
                await session.rollback()
                status, error = "not_sent", str(withheld)
            except Unclear as unclear:
                await session.rollback()
                status, error = "unsure", str(unclear)
            except Refused as refused:
                await session.rollback()
                status, error = "waiting" if attempts <= len(WAITS_S) else "failed", describe(refused)
            except Exception as unknown:
                logger.warning("A delivery to %s has no known outcome", app, exc_info=True)
                await session.rollback()
                status, error = "unsure", describe(unknown)
            # A rollback leaves the row expired, so it is read again before it is written.
            delivery = await session.get(Delivery, delivery_id, populate_existing=True)
            if delivery is None:  # removed while it was being sent
                return None
            try:
                delivery.status, delivery.last_error, delivery.updated_at = status, error, now
                if status == "sent":
                    delivery.external_url = url
                # Unchanged since the claim, it would be left out and the column would write the clock's time.
                flag_modified(delivery, "updated_at")
                if status != "waiting":
                    workspace = await session.get(Workspace, delivery.workspace_id)
                    decision = await session.get(StreamDecision, delivery.decision_id)
                    record(
                        session,
                        {"sent": "delivery_sent", "not_sent": "delivery_not_sent"}.get(
                            status, "delivery_failed"
                        ),
                        SYSTEM,
                        workspace,
                        decision,
                        app=app,
                        status=status,
                    )
                await session.commit()
            except StaleDataError:  # removed between the read above and this write
                await session.rollback()
                return None
            return WAITS_S[attempts - 1] if status == "waiting" else None

    async def _send_outside(
        self, session: AsyncSession, delivery: Delivery, workspace: Workspace, now: datetime
    ) -> str | None:
        """Checks what may go, counts the try in its own commit, then calls. Returns a link to what was made."""
        app = delivery.app
        decision = await session.get(StreamDecision, delivery.decision_id)
        line = await outside.line_of(session, decision, workspace)
        account = outside.account(app)
        over = await outside.over_limit(session, app, delivery.payload.get("by_itself", False), now)
        if over:
            raise Withheld(over)
        # Committed before the call, so that a try counts whatever becomes of it.
        session.add(OutsideCall(app=app, created_at=now))
        await session.commit()
        with recorder.run(
            "send_to_app", part="apps", workspace_id=workspace.id, decision_id=decision.id
        ) as run:
            run.set(app=app, status="unsure")
            module, target = SENDERS[app], outside.target(app)
            try:
                data = await outside.execute(app, account, module.arguments(delivery, target, line))
            except Refused:
                run.set(status="refused")
                raise
            run.set(status="sent")
        return module.link(data, target, line)

    async def beat(self, now: datetime) -> None:
        async with self.sessions() as session:
            waiting = (
                await session.execute(
                    select(Delivery.id, Delivery.app, Delivery.attempts, Delivery.updated_at)
                    .where(Delivery.status == "waiting")
                    .order_by(Delivery.created_at)
                )
            ).all()
        for delivery_id, app, attempts, tried_at in waiting:
            if not attempts or utc(tried_at) + timedelta(seconds=WAITS_S[attempts - 1]) <= now:
                if app in TOOLS:
                    self._start(delivery_id, app)
                else:
                    await self.attempt(delivery_id, now)

    async def close(self) -> None:
        tasks = list(self.tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
