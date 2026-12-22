"""Messages about started fixes: queued with the decision, sent after the commit.

A delivery is claimed as `unsure` before it is sent, so a send that is cut off or times out stays `unsure`
and is never sent again by itself.
"""

import asyncio
import logging
import re
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm.attributes import flag_modified

from app.models.entities import ConnectedApp, Delivery, StreamDecision, Workspace
from app.schemas.apps import DeliveryOut, Message
from app.services.access import SYSTEM, Viewer
from app.services.activity import record, utc
from app.services.connectors import SENDERS, Fix, Refused
from app.services.profiler import ID_VALUE
from app.services.tracing import describe
from app.services.workspaces import Conflict

WAITS_S = (1, 4, 16)
ORDER_ID_CHARS = 40
logger = logging.getLogger(__name__)


def order_reference(decision: StreamDecision) -> str:
    """How a message names an order. The id is what a visitor or a file gave, so anything that is not
    shaped like an id is replaced by a reference of our own."""
    order = decision.external_row_id
    if len(order) <= ORDER_ID_CHARS and re.fullmatch(ID_VALUE, order):
        return order
    return f"ref-{decision.id.hex[:12]}"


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


def messages(decision: StreamDecision, workspace: Workspace, on: dict[str, bool]) -> list[Message]:
    """`on` is what `switched` answered."""
    fix = fix_of(decision, workspace)
    if fix is None:
        return []
    out = []
    for name, app in SENDERS.items():
        title, body = app.message(fix)
        state = "off" if app.STATE == "ready" and not on[name] else app.STATE
        out.append(Message(app=name, state=state, title=title, body=body))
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
            payload={"order": fix.order, "changes": fix.changes},
            status="waiting" if app.STATE == "ready" else "not_connected",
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
    """A person's "send it again" for a delivery that failed or whose outcome is not known."""
    reopened = await session.execute(
        update(Delivery)
        .where(Delivery.id == delivery.id, Delivery.status.in_(("failed", "unsure")))
        .values(status="waiting", attempts=0, last_error=None)
    )
    if not reopened.rowcount:
        raise Conflict("Only a delivery that failed, or whose outcome is not known, can be sent again.")


async def waiting_of(session: AsyncSession, workspace: Workspace) -> list[uuid.UUID]:
    return list(
        await session.scalars(
            select(Delivery.id).where(Delivery.workspace_id == workspace.id, Delivery.status == "waiting")
        )
    )


class Sender:
    """Sends waiting deliveries. A refused one is tried again after 1, 4 and 16 s, then left as failed.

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
        self.retries: set[asyncio.Task] = set()

    async def send(self, ids: list[uuid.UUID]) -> None:
        """One try for each now; later tries run in the background."""
        for delivery_id in ids:
            wait = await self.attempt(delivery_id, self.clock())
            if wait:
                task = asyncio.create_task(self._retry(delivery_id, wait))
                self.retries.add(task)
                task.add_done_callback(self.retries.discard)

    async def _retry(self, delivery_id: uuid.UUID, wait: float) -> None:
        while wait:
            await self.sleep(wait)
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
            app, attempts, error = delivery.app, delivery.attempts, None
            try:
                workspace = await session.get(Workspace, delivery.workspace_id)
                if (await switched(session, workspace))[app]:
                    delivery.external_url = await SENDERS[app].send(session, delivery)
                    status = "sent"
                else:
                    status, error = "failed", "The app was switched off before this was sent."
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
            delivery.status, delivery.last_error, delivery.updated_at = status, error, now
            # Unchanged since the claim, it would be left out and the column would write the clock's time.
            flag_modified(delivery, "updated_at")
            if status != "waiting":
                workspace = await session.get(Workspace, delivery.workspace_id)
                decision = await session.get(StreamDecision, delivery.decision_id)
                record(
                    session,
                    "delivery_sent" if status == "sent" else "delivery_failed",
                    SYSTEM,
                    workspace,
                    decision,
                    app=app,
                    status=status,
                )
            await session.commit()
            return WAITS_S[attempts - 1] if status == "waiting" else None

    async def beat(self, now: datetime) -> None:
        async with self.sessions() as session:
            waiting = (
                await session.execute(
                    select(Delivery.id, Delivery.attempts, Delivery.updated_at)
                    .where(Delivery.status == "waiting")
                    .order_by(Delivery.created_at)
                )
            ).all()
        for delivery_id, attempts, tried_at in waiting:
            if not attempts or utc(tried_at) + timedelta(seconds=WAITS_S[attempts - 1]) <= now:
                await self.attempt(delivery_id, now)

    async def close(self) -> None:
        for task in self.retries:
            task.cancel()
        await asyncio.gather(*self.retries, return_exceptions=True)
