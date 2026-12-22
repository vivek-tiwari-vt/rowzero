"""Whether each part of the product answers. The heartbeat stores what `check` finds; `parts` reads it back."""

import asyncio
import logging
from collections.abc import Awaitable
from datetime import datetime, timedelta
from time import perf_counter
from typing import NamedTuple

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import HealthSample
from app.schemas.record import PartOut, UptimeBar
from app.services.activity import utc
from app.services.gpu_client import GpuClient
from app.services.nebius_llm import NebiusLLM

PARTS = ("database", "model", "ai", "storage")
LIMIT_S = 2.0
SLOW_MS = 1000
AI_EVERY = timedelta(minutes=10)
UPTIME = timedelta(hours=24)
UP = ("running", "slow")
DETAIL = {
    "running": "Answering",
    "slow": "Answering, but slowly",
    "down": "Not answering",
    "not_connected": "Not connected",
}
logger = logging.getLogger(__name__)


class Reading(NamedTuple):
    part: str
    state: str
    latency_ms: float | None


async def timed(part: str, question: Awaitable[bool | None]) -> Reading:
    """The answer True is running, False or no answer in time is down, None is not connected."""
    started = perf_counter()
    try:
        answer = await asyncio.wait_for(question, LIMIT_S)
    except Exception:
        logger.warning("The %s did not answer its health check", part, exc_info=True)
        answer = False
    ms = (perf_counter() - started) * 1000
    if answer is None:
        return Reading(part, "not_connected", None)
    if not answer:
        return Reading(part, "down", ms)
    return Reading(part, "slow" if ms > SLOW_MS else "running", ms)


class Health:
    def __init__(self, sessions: async_sessionmaker[AsyncSession], gpu: GpuClient, llm: NebiusLLM) -> None:
        self.sessions = sessions
        self.gpu = gpu
        self.llm = llm
        self.ai: tuple[datetime, Reading] | None = None

    async def check(self, now: datetime) -> list[Reading]:
        """Asks every part at once. Token Factory is asked at most once in ten minutes."""
        store: list[str] = []

        async def database() -> bool:
            async with self.sessions() as session:
                await session.execute(text("SELECT 1"))
            return True

        async def model() -> bool:
            worker = await self.gpu.health()
            store.append(worker.get("checkpoint_store") or "")
            return worker["connected"]

        async def ai() -> Reading:
            if self.llm.client is None:
                return Reading("ai", "not_connected", None)
            if self.ai is None or now - self.ai[0] >= AI_EVERY:

                async def listed() -> bool:
                    await self.llm.connect()
                    return self.llm.connected

                self.ai = (now, await timed("ai", listed()))
            return self.ai[1]

        first, second, third = await asyncio.gather(
            timed("database", database()), timed("model", model()), ai()
        )
        # The worker keeps its checkpoints in memory when no object store is set up.
        durable = bool(store and store[0]) and not store[0].startswith("memory")
        storage = Reading(
            "storage",
            second.state if durable and second.state in UP else "not_connected",
            second.latency_ms if durable else None,
        )
        return [first, second, third, storage]

    async def parts(self, session: AsyncSession, now: datetime) -> list[PartOut]:
        """The last stored state of each part with a day of hourly bars; asked now if nothing is stored."""
        live: dict[str, Reading] = {}
        out = []
        for part in PARTS:
            mine = HealthSample.part == part
            samples = list(
                await session.scalars(
                    select(HealthSample)
                    .where(mine, HealthSample.created_at >= now - UPTIME)
                    .order_by(HealthSample.created_at)
                )
            )
            since = None
            if samples:
                last = Reading(part, samples[-1].state, samples[-1].latency_ms)
                changed = await session.scalar(
                    select(func.max(HealthSample.created_at)).where(mine, HealthSample.state != last.state)
                )
                first = select(func.min(HealthSample.created_at)).where(mine)
                if changed:
                    first = first.where(HealthSample.created_at > changed)
                since = utc(await session.scalar(first))
            else:
                live = live or {reading.part: reading for reading in await self.check(now)}
                last = live[part]
            out.append(
                PartOut(
                    part=part,
                    state=last.state,
                    detail=DETAIL[last.state],
                    latency_ms=last.latency_ms,
                    since=since,
                    uptime=bars(samples, now),
                )
            )
        return out


def bars(samples: list[HealthSample], now: datetime) -> list[UptimeBar]:
    """One bar for each of the last 24 hours that has samples."""
    hours: dict[int, list[HealthSample]] = {}
    start = now - UPTIME
    for sample in samples:
        index = min(int((utc(sample.created_at) - start) / timedelta(hours=1)), 23)
        hours.setdefault(index, []).append(sample)
    out = []
    for index, group in sorted(hours.items()):
        answered = [sample.latency_ms for sample in group if sample.latency_ms is not None]
        out.append(
            UptimeBar(
                at=start + timedelta(hours=index),
                samples=len(group),
                running=sum(sample.state in UP for sample in group),
                latency_ms=sum(answered) / len(answered) if answered else None,
            )
        )
    return out
