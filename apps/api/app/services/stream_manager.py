import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import Delivery, StreamDecision, WorkspaceRow
from app.schemas.api import DecisionOut, StreamError, StreamState
from app.schemas.profile import Contract
from app.services.access import SYSTEM, Viewer
from app.services.activity import record, seeded_until
from app.services.automations import save_orders
from app.services.deliveries import Sender
from app.services.gpu_client import GpuClient, WorkerRejected, WorkerUnavailable
from app.services.replay_rows import add_round, back_to_seed, drop_added, drop_old
from app.services.scoring import Meter, evaluate
from app.services.tracing import recorder
from app.services.workshop.live import scorer_for
from app.services.workspaces import (
    NotFound,
    active_policy,
    decision_out,
    get_workspace,
    workspace_kpis,
)

BURST_ROWS = 5
QUEUE_SIZE = 256
# A step that fails is tried again after each of these pauses before the replay gives up.
RETRY_S = (1, 2, 4, 8, 15)
# A database that refuses connections raises the driver's own OSError, which SQLAlchemy leaves unwrapped.
DATABASE_AWAY = (SQLAlchemyError, OSError)
# What goes away by itself: the scoring engine, the database, a full pool (a TimeoutError is an OSError).
PASSING = (WorkerUnavailable, *DATABASE_AWAY)
Event = tuple[str, dict[str, Any]]
logger = logging.getLogger(__name__)


@dataclass
class Stream:
    position: int = 0
    restored: bool = False
    speed_ms: int = 900
    # As last read, for when the database cannot be.
    total: int = 0
    round: int | None = None
    task: asyncio.Task | None = None
    subscribers: set[asyncio.Queue] = field(default_factory=set)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    @property
    def running(self) -> bool:
        return self.task is not None and not self.task.done()


class StreamManager:
    """Replays each workspace's stream rows through the scorer and broadcasts what happens to SSE subscribers.

    One stream per workspace, shared by everyone watching it. A position lives in memory and is rebuilt from the
    stored decisions the first time a stream is used after start-up. `restore` needs the stream's lock.
    """

    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        gpu: GpuClient,
        sender: Sender,
        ceiling_usd: float,
        originals: Mapping[str, int] | None = None,
        sleep: Callable[[float], Awaitable[object]] = asyncio.sleep,
    ) -> None:
        """`originals` is each template's number of replay rows: a business made from one never runs out."""
        self.sessions = sessions
        self.gpu = gpu
        self.sender = sender
        self.ceiling_usd = ceiling_usd
        self.originals = originals or {}
        self.sleep = sleep
        self.streams: dict[str, Stream] = {}

    def stream(self, slug: str) -> Stream:
        return self.streams.setdefault(slug, Stream())

    def subscribe(self, slug: str) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_SIZE)
        self.stream(slug).subscribers.add(queue)
        return queue

    def unsubscribe(self, slug: str, queue: asyncio.Queue) -> None:
        self.stream(slug).subscribers.discard(queue)

    def publish(self, slug: str | None, event: str, payload: Contract) -> None:
        """Sends an event to one workspace's subscribers, or to everyone when slug is None. A full queue loses its oldest."""
        streams = [self.stream(slug)] if slug else list(self.streams.values())
        data = payload.model_dump(mode="json")
        for stream in streams:
            for queue in stream.subscribers:
                if queue.full():
                    queue.get_nowait()
                queue.put_nowait((event, data))

    async def total(self, session: AsyncSession, workspace_id) -> int:
        # Not a count: old added rows are removed, and `position` must stay within the total.
        last = await session.scalar(
            select(func.max(WorkspaceRow.position)).where(
                WorkspaceRow.workspace_id == workspace_id, WorkspaceRow.split == "stream"
            )
        )
        return 0 if last is None else last + 1

    async def next_row(self, session: AsyncSession, workspace, position: int) -> WorkspaceRow | None:
        query = (
            select(WorkspaceRow)
            .where(
                WorkspaceRow.workspace_id == workspace.id,
                WorkspaceRow.split == "stream",
                WorkspaceRow.position >= position,
            )
            .order_by(WorkspaceRow.position)
            .limit(1)
        )
        row = await session.scalar(query)
        originals = self.originals.get(workspace.industry_template)
        if row is None and originals and await add_round(session, workspace, originals):
            await drop_old(session, workspace, originals, datetime.now(UTC))
            row = await session.scalar(query)
        return row

    async def restore(self, slug: str) -> None:
        """Sets the position to one past the last stream row that has a stored decision. Once per stream."""
        stream = self.stream(slug)
        if stream.restored:
            return
        async with self.sessions() as session:
            workspace = await get_workspace(session, slug, SYSTEM)
            last = await session.scalar(
                select(func.max(WorkspaceRow.position)).where(
                    WorkspaceRow.workspace_id == workspace.id,
                    WorkspaceRow.split == "stream",
                    WorkspaceRow.external_row_id.in_(
                        select(StreamDecision.external_row_id).where(
                            StreamDecision.workspace_id == workspace.id
                        )
                    ),
                )
            )
            stream.position = 0 if last is None else last + 1
            # A demo found at its end gets its next round now, so it never reads as finished.
            await self.next_row(session, workspace, stream.position)
            await session.commit()
        stream.restored = True

    async def state(self, slug: str) -> StreamState:
        if not self.stream(slug).restored:
            async with self.stream(slug).lock:
                await self.restore(slug)
        async with self.sessions() as session:
            workspace = await get_workspace(session, slug, SYSTEM)
            total = await self.total(session, workspace.id)
        self.stream(slug).total = total
        return self._state(slug)

    def _state(self, slug: str) -> StreamState:
        stream = self.stream(slug)
        return StreamState(
            running=stream.running, position=stream.position, total=stream.total, speed_ms=stream.speed_ms
        )

    async def step(self, slug: str) -> DecisionOut | None:
        """Scores the next stream row, stores the decision and broadcasts it. None when the stream is used up."""
        async with self.stream(slug).lock:
            return await self.locked_step(slug)

    async def locked_step(self, slug: str) -> DecisionOut | None:
        """step, for a caller that already holds the stream's lock."""
        stream = self.stream(slug)
        await self.restore(slug)
        async with self.sessions() as session:
            workspace = await get_workspace(session, slug, SYSTEM)
            stream.round = self.originals.get(workspace.industry_template)
            row = await self.next_row(session, workspace, stream.position)
            if row is None:
                return None
            with recorder.run("check_order", part="api", workspace_id=workspace.id) as check:
                with recorder.step("hide_details", part="api") as step:
                    # Replayed orders had their personal details replaced when they were stored.
                    features = row.masked_payload
                    step.set(at_import=True)
                with recorder.step("load_rules", part="database"):
                    policy = await active_policy(session, workspace)
                    scorer, bundle = await scorer_for(session, workspace, policy, self.gpu)
                meter = Meter()
                # Holds no connection while the scoring engine answers.
                await session.commit()
                [evaluation] = await evaluate(scorer, workspace, policy, bundle, [features], meter)
                [decision], waiting = await save_orders(
                    session,
                    SYSTEM,
                    workspace,
                    policy,
                    [(evaluation, row.external_row_id, row.evidence_image)],
                    self.ceiling_usd,
                )
                check.decision_id = decision.id
                stream.position = row.position + 1
                if waiting:
                    with recorder.step("send_to_app", part="apps"):
                        await self.sender.send(waiting)
            # The next round is added as soon as the last row is scored: a paused demo is never at its end.
            await self.next_row(session, workspace, stream.position)
            await session.commit()
            await session.refresh(decision)
            created = decision_out(decision, workspace)
            kpis = await workspace_kpis(session, workspace)
        self.publish(slug, "decision_created", created)
        self.publish(slug, "finops_telemetry", meter.telemetry())
        self.publish(slug, "workspace_kpis", kpis)
        return created

    async def run(self, slug: str) -> None:
        stream = self.stream(slug)
        failures, broke = 0, None
        try:
            while True:
                try:
                    if await self.step(slug) is None:
                        break
                except PASSING as error:
                    if failures == len(RETRY_S):
                        raise
                    logger.warning("A step of the replay of %s failed and is tried again: %r", slug, error)
                    await self.sleep(RETRY_S[failures])
                    failures += 1
                    continue
                failures = 0
                # A demo never runs out, so an unwatched replay stops where a round ends.
                if not stream.subscribers and stream.round and stream.position % stream.round == 0:
                    break
                await asyncio.sleep(stream.speed_ms / 1000)
        except (WorkerUnavailable, WorkerRejected, NotFound) as error:
            broke = str(error)
        except DATABASE_AWAY:
            logger.exception("The replay of %s gave up", slug)
            broke = "The database does not answer, so the replay stopped. Start it again in a minute."
        finally:
            stream.task = None
            with contextlib.suppress(NotFound):  # the business was removed while it was replaying
                try:
                    state = await self.state(slug)
                except DATABASE_AWAY:
                    state = self._state(slug)
                self.publish(slug, "stream_status", state)
            # After the status, which would wipe it from the page.
            if broke:
                self.publish(slug, "stream_error", StreamError(message=broke))

    async def trim(self, slug: str) -> None:
        """Holds a demo to its ceiling of orders; for orders that were not replayed."""
        async with self.stream(slug).lock, self.sessions() as session:
            workspace = await get_workspace(session, slug, SYSTEM)
            if originals := self.originals.get(workspace.industry_template):
                await drop_old(session, workspace, originals, datetime.now(UTC))
                await session.commit()

    async def stop(self, slug: str) -> None:
        stream = self.stream(slug)
        if stream.task is not None:
            task, stream.task = stream.task, None
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def forget(self, slug: str) -> None:
        """For a business that is being removed: stops its replay and drops its position."""
        await self.stop(slug)
        self.streams.pop(slug, None)

    async def note(self, slug: str, actor: Viewer, kind: str, burst: bool = False) -> None:
        async with self.sessions() as session:
            record(session, kind, actor, await get_workspace(session, slug, SYSTEM), burst=burst)
            await session.commit()

    async def control(self, slug: str, action: str, speed_ms: int, actor: Viewer = SYSTEM) -> StreamState:
        """Writes the record line for `actor`, but none when the replay was already as asked."""
        stream = self.stream(slug)
        stream.speed_ms = speed_ms
        kind = None
        if action == "start" and not stream.running:
            stream.task = asyncio.create_task(self.run(slug))
            kind = "replay_started"
        elif action == "pause" and stream.running:
            await self.stop(slug)
            kind = "replay_paused"
        elif action == "reset":
            await self.stop(slug)
            async with stream.lock, self.sessions() as session:
                workspace = await get_workspace(session, slug, SYSTEM)
                originals = self.originals.get(workspace.industry_template)
                seeded = (await seeded_until(session)).get(workspace.id)
                if seeded and originals:
                    # A shared demo keeps the week it was seeded with.
                    await back_to_seed(session, workspace, originals, seeded)
                    stream.restored = False
                else:
                    stream.position, stream.restored = 0, True
                    for table in (Delivery, StreamDecision):
                        await session.execute(delete(table).where(table.workspace_id == workspace.id))
                    if originals:
                        await drop_added(session, workspace, originals)
                record(session, "replay_reset", actor, workspace, burst=False)
                await session.commit()
                self.publish(slug, "workspace_kpis", await workspace_kpis(session, workspace))
        elif action == "inject_anomaly_burst":
            async with stream.lock:
                await self.restore(slug)
                async with self.sessions() as session:
                    workspace = await get_workspace(session, slug, SYSTEM)
                    first_zero_day = await session.scalar(
                        select(func.min(WorkspaceRow.position)).where(
                            WorkspaceRow.workspace_id == workspace.id,
                            WorkspaceRow.split == "stream",
                            WorkspaceRow.is_zero_day,
                        )
                    )
                stream.position = max(stream.position, first_zero_day or 0)
                scored = 0
                while scored < BURST_ROWS and await self.locked_step(slug) is not None:
                    scored += 1
                if scored:
                    kind = "replay_started"
        state = await self.state(slug)
        self.publish(slug, "stream_status", state)
        # Written last: an await between starting the task and `state` lets the task take the stream's lock,
        # and this request would then wait for its whole step.
        if kind:
            await self.note(slug, actor, kind, burst=action == "inject_anomaly_burst")
        return state

    async def close(self) -> None:
        for slug in list(self.streams):
            await self.stop(slug)
