"""Health checks and the heartbeat, with the time passed in."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models.entities import Activity, HealthSample, Span
from app.services import heartbeat
from tests.conftest import Api, ScriptedTokenFactory

V1 = "/api/v1"


async def count(api: Api, table: type) -> int:
    async with api.app.state.sessions() as session:
        return await session.scalar(select(func.count()).select_from(table))


async def test_a_part_going_down_and_coming_back_writes_one_line_each(api: Api) -> None:
    beat = api.app.state.heartbeat.beat
    worker = api.app.state.gpu.tiers[0]
    healthy, now = worker.http.base_url, datetime.now(UTC)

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
        raise OSError("unreachable")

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
    assert worker.http.base_url == healthy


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

    async def counted() -> None:
        asked.append(1)
        await connect()

    health.llm.connect = counted
    now = datetime.now(UTC)
    for minutes, expected in ((0, 1), (9, 1), (10, 2)):
        readings = await health.check(now + timedelta(minutes=minutes))
        assert len(asked) == expected
        assert next(r.state for r in readings if r.part == "ai") == "running"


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
