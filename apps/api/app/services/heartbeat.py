"""One round every `HEARTBEAT_S`: store the health of each part, remove old records, run the extra jobs."""

import asyncio
import logging
from collections import deque
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import DemoSeed, HealthSample, OutsideCall, Span, StreamDecision
from app.services.access import SYSTEM
from app.services.activity import record
from app.services.health import UP, Health, Reading

SPAN_DAYS = 7
SPAN_ROWS = 50_000
SAMPLE_DAYS = 30
CALL_DAYS = 31
# Rounds kept while the database cannot be written: a day of them.
UNWRITTEN_ROUNDS = 24 * 60
Job = Callable[[datetime], Awaitable[object]]
logger = logging.getLogger(__name__)


class Heartbeat:
    """Append to `jobs` at start-up; each is called with the time of the round."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession], health: Health, every_s: float) -> None:
        self.sessions = sessions
        self.health = health
        self.every_s = every_s
        self.jobs: list[Job] = []
        self.unwritten: deque[tuple[datetime, list[Reading]]] = deque(maxlen=UNWRITTEN_ROUNDS)
        self.task: asyncio.Task | None = None

    async def beat(self, now: datetime) -> None:
        """One round. A step that fails is logged and the others still run."""
        for job in (self.sample, self.tidy, *self.jobs):
            try:
                await job(now)
            except Exception:
                logger.exception("A heartbeat job failed: %s", getattr(job, "__name__", "job"))

    async def sample(self, now: datetime) -> None:
        """Stores each part's state, and writes one line when a part goes down or comes back.

        Rounds that cannot be stored are kept and written, with their own times, by the next one that can.
        """
        self.unwritten.append((now, await self.health.check(now)))
        async with self.sessions() as session:
            for at, readings in self.unwritten:
                for reading in readings:
                    before = await session.scalar(
                        select(HealthSample.state)
                        .where(HealthSample.part == reading.part)
                        .order_by(HealthSample.created_at.desc())
                        .limit(1)
                    )
                    change = None
                    if reading.state == "down" and before != "down":
                        change = "part_down"
                    elif before == "down" and reading.state in UP:
                        change = "part_up"
                    # A part that never answered was never connected: it neither stops nor comes back.
                    if change and await self.health.has_worked(session, reading.part):
                        record(session, change, SYSTEM, part=reading.part).created_at = at
                    if reading.state in UP:
                        self.health.worked[reading.part] = True
                    session.add(HealthSample(created_at=at, **reading._asdict()))
            await session.commit()
        self.unwritten.clear()

    async def tidy(self, now: datetime) -> None:
        async with self.sessions() as session:
            # The steps of a seeded demo's stored orders stay: their week is moved on, not scored again.
            demo = StreamDecision.workspace_id.in_(select(DemoSeed.workspace_id))
            traces = select(StreamDecision.trace_id).where(demo, StreamDecision.trace_id.is_not(None))
            removable = ~or_(
                and_(
                    Span.decision_id.is_not(None), Span.decision_id.in_(select(StreamDecision.id).where(demo))
                ),
                Span.trace_id.in_(traces),
            )
            await session.execute(
                delete(Span).where(Span.started_at < now - timedelta(days=SPAN_DAYS), removable)
            )
            oldest_kept = await session.scalar(
                select(Span.started_at).order_by(Span.started_at.desc()).offset(SPAN_ROWS - 1).limit(1)
            )
            if oldest_kept is not None:
                await session.execute(delete(Span).where(Span.started_at < oldest_kept, removable))
            await session.execute(
                delete(HealthSample).where(HealthSample.created_at < now - timedelta(days=SAMPLE_DAYS))
            )
            await session.execute(
                delete(OutsideCall).where(OutsideCall.created_at < now - timedelta(days=CALL_DAYS))
            )
            await session.commit()

    def start(self) -> None:
        if self.every_s > 0:
            self.task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self.task is not None:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            self.task = None

    async def _run(self) -> None:
        while True:
            await self.beat(datetime.now(UTC))
            await asyncio.sleep(self.every_s)
