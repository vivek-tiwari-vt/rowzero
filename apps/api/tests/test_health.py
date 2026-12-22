"""Health checks and the heartbeat, with the time passed in."""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError

from app.models.entities import Activity, HealthSample, Span, Workspace
from app.services import health as health_checks
from app.services import heartbeat
from app.services.gpu_client import Tier
from app.services.workflows.health_round import check_parts
from tests.conftest import Api, ScriptedTokenFactory

V1 = "/api/v1"


async def count(api: Api, table: type) -> int:
    async with api.app.state.sessions() as session:
        return await session.scalar(select(func.count()).select_from(table))


async def test_a_part_going_down_and_coming_back_writes_one_line_each(api: Api) -> None:
    beat = api.app.state.heartbeat.beat
    worker = api.app.state.gpu.tiers[0]
    now = datetime.now(UTC)

    async def lines() -> list[tuple[str, dict]]:
        async with api.app.state.sessions() as session:
            found = await session.scalars(select(Activity).order_by(Activity.created_at))
            return [(line.kind, line.details) for line in found if line.kind.startswith("part_")]

    async def model() -> dict:
        return next(p for p in (await api.client.get(f"{V1}/parts")).json() if p["part"] == "model")

    await beat(now - timedelta(minutes=5))
    assert await lines() == [] and (await model())["state"] == "running"

    send = worker.http.send

    async def unreachable(*args: object, **kwargs: object) -> None:
        raise httpx.ConnectError("unreachable")

    worker.http.send = unreachable
    await beat(now - timedelta(minutes=4))
    await beat(now - timedelta(minutes=3))
    down = await model()
    assert down["state"] == "down"
    assert datetime.fromisoformat(down["since"]) == now - timedelta(minutes=4)

    worker.http.send = send
    await beat(now - timedelta(minutes=2))
    await beat(now - timedelta(minutes=1))
    assert await lines() == [("part_down", {"part": "model"}), ("part_up", {"part": "model"})]
    up = await model()
    assert datetime.fromisoformat(up["since"]) == now - timedelta(minutes=2)
    assert sum(bar["samples"] for bar in up["uptime"]) == 5
    assert sum(bar["running"] for bar in up["uptime"]) == 3


async def test_parts_are_asked_when_nothing_is_stored(api: Api) -> None:
    states = {part["part"]: part["state"] for part in (await api.client.get(f"{V1}/parts")).json()}
    assert states == {
        "database": "running",
        "model": "running",
        "ai": "not_connected",
        "storage": "not_connected",
    }
    assert await count(api, HealthSample) == 0


async def test_token_factory_is_asked_at_most_once_in_ten_minutes(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    health = api_with_llm.app.state.health
    asked: list[int] = []
    connect = health.llm.connect

    async def counted() -> bool:
        asked.append(1)
        return await connect()

    health.llm.connect = counted
    now = datetime.now(UTC)
    # The list was read at start-up, so the first question comes ten minutes after the first check.
    for minutes, expected in ((0, 0), (9, 0), (10, 1), (19, 1), (20, 2)):
        readings = await health.check(now + timedelta(minutes=minutes))
        assert len(asked) == expected
        assert next(r.state for r in readings if r.part == "ai") == "running"


async def test_a_failing_model_list_reads_down_and_switches_nothing_off(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    state = api_with_llm.app.state
    now = datetime.now(UTC)
    await state.health.check(now)
    handle = token_factory.handle

    def no_list(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403) if request.url.path.endswith("/models") else handle(request)

    state.llm.client._client._transport = httpx.MockTransport(no_list)
    readings = await state.health.check(now + timedelta(minutes=10))
    assert next(r.state for r in readings if r.part == "ai") == "down"
    assert state.llm.connected and state.llm.model("fast")

    state.llm.connected = False
    state.llm.client._client._transport = httpx.MockTransport(handle)
    readings = await state.health.check(now + timedelta(minutes=20))
    assert next(r.state for r in readings if r.part == "ai") == "running" and state.llm.connected


@pytest.mark.parametrize("fallback", [False, True])
async def test_a_slow_worker_reads_slow_and_is_not_taken_out_of_use(
    api: Api, monkeypatch: pytest.MonkeyPatch, fallback: bool
) -> None:
    monkeypatch.setattr(health_checks, "SLOW_MS", 20)
    monkeypatch.setattr(health_checks, "LIMIT_S", 0.16)
    # Leaves 80 ms after a hanging primary is given up on, so a busy machine does not fail the test.
    monkeypatch.setattr(health_checks, "PROBE_SHARE", 0.5)
    gpu = api.app.state.gpu
    primary = gpu.tiers[0]
    send, delay = primary.http.send, 0.04

    async def late(*args: object, **kwargs: object) -> httpx.Response:
        await asyncio.sleep(delay)
        return await send(*args, **kwargs)

    primary.http.send = late
    if fallback:
        gpu.tiers.append(
            Tier("fallback", httpx.AsyncClient(transport=primary.http._transport, base_url="http://b"))
        )

    async def model() -> str:
        readings = await api.app.state.health.check(datetime.now(UTC))
        return next(r.state for r in readings if r.part == "model")

    assert await model() == "slow"
    delay = 0.19  # longer than the whole limit: a hanging primary
    assert await model() == ("slow" if fallback else "down")
    assert primary.down_until == 0.0


async def test_a_question_that_outlasts_the_limit_reads_down(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(health_checks, "LIMIT_S", 0.05)

    async def never() -> bool:
        await asyncio.sleep(0.19)
        return True

    assert (await health_checks.timed("database", never())).state == "down"


async def test_an_outage_of_the_database_is_written_when_it_is_back(api: Api) -> None:
    state = api.app.state
    start = datetime.now(UTC) - timedelta(minutes=10)
    times = [start + timedelta(minutes=minute) for minute in range(4)]
    await state.heartbeat.beat(times[0])
    working = state.sessions

    def gone() -> None:
        raise OperationalError("SELECT 1", {}, OSError("no database"))

    state.health.sessions = state.heartbeat.sessions = gone
    await state.heartbeat.beat(times[1])
    await state.heartbeat.beat(times[2])
    state.health.sessions = state.heartbeat.sessions = working
    await state.heartbeat.beat(times[3])

    async with working() as session:
        lines = list(await session.scalars(select(Activity).order_by(Activity.created_at)))
        samples = list(
            await session.scalars(
                select(HealthSample).where(HealthSample.part == "database").order_by(HealthSample.created_at)
            )
        )
    assert [(line.kind, line.created_at.replace(tzinfo=UTC)) for line in lines] == [
        ("part_down", times[1]),
        ("part_up", times[3]),
    ]
    assert [sample.state for sample in samples] == ["running", "down", "down", "running"]
    assert not state.heartbeat.unwritten


async def test_old_records_are_removed_and_a_failing_job_stops_nothing(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(heartbeat, "SPAN_ROWS", 3)
    now = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        for days in (8, 1, 1, 1, 0, 0):
            session.add(
                Span(
                    trace_id="t",
                    name="save",
                    part="database",
                    started_at=now - timedelta(days=days, seconds=len(session.new)),
                    duration_ms=1,
                )
            )
        session.add(HealthSample(part="ai", state="running", created_at=now - timedelta(days=31)))
        await session.commit()
    ran: list[datetime] = []

    async def fails(at: datetime) -> None:
        raise RuntimeError("no")

    async def works(at: datetime) -> None:
        ran.append(at)

    api.app.state.heartbeat.jobs += [fails, works]
    await api.app.state.heartbeat.beat(now)
    assert ran == [now]
    assert await count(api, Span) == 3
    assert await count(api, HealthSample) == 4


async def test_steps_older_than_seven_days_are_removed_without_the_row_cap(api: Api) -> None:
    now = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        for days in (8, 6):
            session.add(
                Span(
                    trace_id=str(days),
                    name="save",
                    part="database",
                    started_at=now - timedelta(days=days),
                    duration_ms=1,
                )
            )
        await session.commit()
    await api.app.state.heartbeat.tidy(now)
    async with api.app.state.sessions() as session:
        assert list(await session.scalars(select(Span.trace_id))) == ["6"]


async def test_storage_is_not_said_to_answer_when_nobody_asked_it(api: Api) -> None:
    now = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        session.add(HealthSample(part="storage", state="running", created_at=now))
        await session.commit()
    parts = (await api.client.get(f"{V1}/parts")).json()
    storage = next(part for part in parts if part["part"] == "storage")
    assert storage["state"] == "running" and "Answering" not in storage["detail"]


async def test_a_part_that_never_answered_is_not_connected_and_no_news(api: Api) -> None:
    beat = api.app.state.heartbeat.beat
    worker = api.app.state.gpu.tiers[0]
    send = worker.http.send

    async def unreachable(*args: object, **kwargs: object) -> None:
        raise httpx.ConnectError("unreachable")

    async def model() -> str:
        parts = (await api.client.get(f"{V1}/parts")).json()
        return next(p["state"] for p in parts if p["part"] == "model")

    now = datetime.now(UTC)
    worker.http.send = unreachable
    assert await model() == "not_connected"
    await beat(now - timedelta(minutes=3))
    await beat(now - timedelta(minutes=2))
    assert await model() == "not_connected"
    # The round people start by hand gives the same answer as the parts page.
    round_context = SimpleNamespace(
        engine=api.app.state.workflows,
        workspace=lambda session: session.scalar(select(Workspace).limit(1)),
    )
    assert (await check_parts(round_context))["parts"]["model"] == "not_connected"
    worker.http.send = send
    await beat(now - timedelta(minutes=1))
    assert await model() == "running"
    async with api.app.state.sessions() as session:
        lines = await session.scalars(select(Activity.kind))
        assert not [kind for kind in lines if kind.startswith("part_")]
    worker.http.send = unreachable
    await beat(now)
    assert await model() == "down"
