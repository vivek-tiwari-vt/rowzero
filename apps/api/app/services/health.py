"""Whether each part of the product answers. The heartbeat stores what `check` finds; `parts` reads it back."""

import asyncio
import logging
from collections.abc import Awaitable
from datetime import datetime, timedelta
from time import perf_counter
from typing import Any, NamedTuple

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import HealthSample
from app.schemas.api import PreemptionDrill
from app.schemas.apps import State
from app.schemas.gpu import NVIDIA_ENGINES
from app.schemas.record import PartOut, UptimeBar
from app.services.access import Viewer
from app.services.activity import record, utc
from app.services.gpu_client import GpuClient
from app.services.nebius_llm import MODELS_TIMEOUT_S, NO_ANSWER, NebiusLLM

PARTS = ("database", "model", "ai", "storage")
LIMIT_S = 2.0
SLOW_MS = 1000
AI_EVERY = timedelta(minutes=10)
AI_RETRY = timedelta(minutes=1)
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


# The worker is given a little less than the whole limit, so a slow answer is not cut off as none.
PROBE_SHARE = 0.9


def engine_state(engine: str | None) -> State:
    """What the model's answers say about which model it is."""
    if engine is None:
        return State("needs_key", "The model has not answered yet.")
    if engine not in NVIDIA_ENGINES:
        return State("stand_in", "A simple stand-in is running, not the NVIDIA model.")
    if engine.endswith("cuda"):
        return State("ready", "NVIDIA's table model answered, on a GPU.")
    return State("ready", "NVIDIA's small table model answered, on a processor.")


async def timed(part: str, question: Awaitable[bool | None], limit_s: float | None = None) -> Reading:
    """The answer True is running, False or no answer in time is down, None is not connected."""
    started = perf_counter()
    try:
        answer = await asyncio.wait_for(question, limit_s or LIMIT_S)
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
        # By part: whether a stored sample was ever up. Read once, then kept by the heartbeat.
        self.worked: dict[str, bool] = {}

    async def has_worked(self, session: AsyncSession, part: str) -> bool:
        if part not in self.worked:
            mine = (HealthSample.part == part, HealthSample.state.in_(UP))
            self.worked[part] = (
                await session.scalar(select(HealthSample.id).where(*mine).limit(1)) is not None
            )
        return self.worked[part]

    async def shown(self, session: AsyncSession, part: str, state: str) -> str:
        """A reading as people are told it: "down" is a part that worked and stopped, one that never
        worked was never connected."""
        if state in UP:
            return state
        return "down" if await self.has_worked(session, part) else "not_connected"

    async def check(self, now: datetime, patient: bool = True) -> list[Reading]:
        """Asks every part at once. Token Factory is asked at most once in ten minutes, one that never connected
        every minute. Without `patient`, as while a page waits, it gets no longer than the other parts."""
        store: list[str] = []

        async def database() -> bool:
            async with self.sessions() as session:
                await session.execute(text("SELECT 1"))
            return True

        async def model() -> bool:
            worker = await self.gpu.probe(LIMIT_S * PROBE_SHARE)
            if worker is None:
                return False
            store.append(worker.get("checkpoint_store") or "")
            return True

        async def ai() -> Reading:
            if self.llm.client is None:
                return Reading("ai", "not_connected", None)
            if self.ai is None and self.llm.connected:
                # The list was read at start-up, so it is not asked for again straight away.
                self.ai = (now, Reading("ai", "running", None))
            # One that was never connected is tried every minute, and given as long as the list may take.
            every = AI_EVERY if self.llm.connected else AI_RETRY
            if self.ai is None or now - self.ai[0] >= every:
                limit = MODELS_TIMEOUT_S if patient and not self.llm.connected else LIMIT_S
                self.ai = (now, await timed("ai", self.llm.connect(), limit))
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
                if not live:
                    await session.commit()  # only reads so far; no connection waits for the parts
                    live = {reading.part: reading for reading in await self.check(now, patient=False)}
                last = live[part]
            last = last._replace(state=await self.shown(session, part, last.state))
            detail = DETAIL[last.state]
            if part == "ai" and self.llm.client is not None and not self.llm.connected:
                detail = NO_ANSWER
            if part == "model" and last.state in UP and self.gpu.engine:
                detail = engine_state(self.gpu.engine)[1]
            if part == "storage" and last.state in UP:
                # The worker only says which store is set up; nothing reads or writes it for this check.
                detail = "Set up on the model worker, not checked by itself"
            out.append(
                PartOut(
                    part=part,
                    state=last.state,
                    detail=detail,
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


async def recovery_drill(
    gpu: GpuClient, streams: Any, session: AsyncSession, actor: Viewer
) -> PreemptionDrill:
    """Has the answering worker write its checkpoints, drop its state and reload it; tells every open
    stream and adds a line. The caller commits."""
    drill, tier = await gpu.simulate_preemption()
    report = PreemptionDrill(tier=tier, **drill)
    streams.publish(None, "spot_failover_recovered", report)
    record(session, "recovery_drill", actor, recovery_ms=report.recovery_ms, zero_loss=report.zero_loss)
    return report
