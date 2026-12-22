"""The public link stays up by itself: nothing holds a connection while it waits, what fails is tried again,
a demo stays bounded and goes back to its set-up state, and what is cancelled or away is not a failure."""

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from cryptography.fernet import Fernet
from fakes import TAKEN
from pydantic import SecretStr
from sqlalchemy import delete, func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from test_access import PASSWORD, add_business, browser, sign_up
from test_endless import OTHER, SHOP, V1, business, move, names_by_time, seeded_demo
from test_own_live import TOPICS, make, steps, train, until

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from app import main
from app.config import Settings
from app.models.entities import (
    Activity,
    Delivery,
    HealthSample,
    Span,
    StreamDecision,
    User,
    WorkflowRun,
    WorkspaceRow,
)
from app.schemas.seed import SeedTemplate
from app.services import health as health_service
from app.services import heartbeat, observability, replay_rows
from app.services.gpu_client import GpuClient, WorkerUnavailable
from app.services.nebius_llm import NO_ANSWER, LlmUnavailable
from app.services.restore import restore_idle
from app.services.seeder import load_templates
from app.services.tracing import recorder
from checkpoint_store import CheckpointStore
from conftest import DATASETS_DIR, Api, ScriptedTokenFactory, running, tier
from worker import Worker


def held() -> int:
    """Connections checked out, leaving out the one the trace writer takes by itself once a second."""
    return sum(task is not recorder.task for task in TAKEN.values())


class Watched(GpuClient):
    """The real client; notes how many connections are checked out while the engine is asked."""

    api: Api | None = None
    seen: list[int]

    async def _first_answering(self, *args, **kwargs):
        if self.api:
            self.seen.append(held())
        return await super()._first_answering(*args, **kwargs)


async def test_no_connection_waits_for_the_scoring_engine(
    settings: Settings, worker: Worker, templates: list[SeedTemplate]
) -> None:
    gpu = Watched([tier("primary", worker)], score_timeout_s=3.0)
    gpu.seen = []
    async with running(settings, gpu) as api:
        rows = next(t for t in templates if t.slug == OTHER).stream[:2]
        first = (await api.client.post(f"{V1}/workspaces/{OTHER}/score", json={"rows": rows})).json()
        detail = (await api.client.get(f"{V1}/workspaces/{OTHER}")).json()
        order, anchor = first["decisions"][0], detail["anchors"][0]
        calls = [
            ("POST", f"/workspaces/{OTHER}/score", {"rows": rows}),
            ("PATCH", f"/workspaces/{OTHER}/anchors/{anchor['id']}", {"is_enabled": False}),
            ("PUT", f"/workspaces/{OTHER}/policy", {"risk_threshold": 0.5}),
            ("POST", f"/decisions/{order['id']}/feedback", {"corrected_label": order["predicted_class"]}),
            ("POST", f"/workspaces/{OTHER}/arena/run", {"anchor_count": 8, "test_rows": 25}),
        ]
        gpu.api = api
        for method, path, body in calls:
            gpu.seen = []
            reply = await api.client.request(method, V1 + path, json=body)
            assert reply.status_code == 200, (path, reply.text)
            assert gpu.seen and set(gpu.seen) == {0}, (path, gpu.seen)
        gpu.seen = []
        await api.app.state.streams.step(OTHER)
        assert gpu.seen == [0]


async def test_no_connection_waits_for_the_language_model(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory, templates: list[SeedTemplate]
) -> None:
    seen: list[int] = []
    api_of: list[Api] = []

    def slow(body: dict) -> dict:
        seen.append(held())
        return {"content": json.dumps({"label": "x", "confidence": 0.5})}

    async with running(settings, gpu, token_factory.llm()) as api:
        api_of.append(api)
        rows = next(t for t in templates if t.slug == OTHER).stream[:1]
        made = (await api.client.post(f"{V1}/workspaces/{OTHER}/score", json={"rows": rows})).json()
        order = made["decisions"][0]["id"]
        own = {"name": "Tickets", "kind": "sort", "goal": "Sort tickets by team.", "answers": ["a", "b"]}
        for path, body in (
            (f"/decisions/{order}/forensics", None),
            (f"/workspaces/{OTHER}/arena/run", {"anchor_count": 8, "test_rows": 25}),
            (f"/workspaces/{OTHER}/own-ai", own),
            (f"/workspaces/{OTHER}/screens/write", {"question": "Orders by day"}),
        ):
            seen.clear()
            token_factory.replies = [slow] * 100
            reply = await api.client.post(V1 + path, json=body)
            assert seen and set(seen) == {0}, (path, reply.status_code, reply.text[:600])


async def test_the_business_page_needs_only_one_connection(
    settings: Settings, gpu: GpuClient, monkeypatch
) -> None:
    def one(url: str):
        return create_async_engine(url, pool_size=1, max_overflow=0, pool_timeout=2)

    monkeypatch.setattr(main, "make_engine", one)
    async with running(settings, gpu) as api:
        assert (await api.client.get(f"{V1}/workspaces/{OTHER}")).status_code == 200


async def until_error(queue: asyncio.Queue) -> list[tuple[str, dict]]:
    """Up to the replay's own error. Waiting for a status that says stopped is not enough: with no pauses the
    replay can end before the answer to "start" is worked out."""
    events: list[tuple[str, dict]] = []
    while not events or events[-1][0] != "stream_error":
        events.append(await asyncio.wait_for(queue.get(), timeout=5))
    return [event for event in events if event[0] != "activity_added"]


@pytest.mark.parametrize(
    "error", [WorkerUnavailable("away"), OperationalError("q", {}, Exception()), TimeoutError()]
)
async def test_a_failed_step_is_tried_five_times_before_the_page_hears_of_it(api: Api, error) -> None:
    streams = api.app.state.streams
    pauses: list[float] = []

    async def pause(seconds: float) -> None:
        pauses.append(seconds)

    async def step(slug: str):
        raise error

    streams.sleep, streams.step = pause, step
    queue = streams.subscribe(SHOP)
    await streams.control(SHOP, "start", 50)
    events = await until_error(queue)
    assert pauses == [1, 2, 4, 8, 15]
    # The error comes after the last status, so that the status does not wipe it.
    assert events[-2][0] == "stream_status" and not events[-2][1]["running"]


async def test_a_database_that_refuses_connections_is_tried_again_and_said(api: Api) -> None:
    streams = api.app.state.streams
    pauses: list[float] = []

    async def pause(seconds: float) -> None:
        pauses.append(seconds)

    await streams.state(SHOP)
    # Nothing listens on port 1: the driver's own ConnectionRefusedError comes through unwrapped.
    away = create_async_engine("postgresql+asyncpg://u:p@127.0.0.1:1/x")
    streams.sessions, real, streams.sleep = async_sessionmaker(away), streams.sessions, pause
    queue = streams.subscribe(SHOP)
    streams.stream(SHOP).task = asyncio.create_task(streams.run(SHOP))
    events = await until_error(queue)
    streams.sessions = real
    await away.dispose()
    assert pauses == [1, 2, 4, 8, 15]
    assert [name for name, _ in events] == ["stream_status", "stream_error"] and not events[0][1]["running"]


async def test_a_replay_recovers_and_can_be_stopped_in_a_pause(api: Api) -> None:
    streams = api.app.state.streams
    real, calls, waiting, again = streams.step, [], asyncio.Event(), asyncio.Event()

    async def step(slug: str):
        calls.append(slug)
        if len(calls) == 1:
            raise WorkerUnavailable("away")
        again.set()
        return await real(slug)

    async def at_once(_: float) -> None:
        pass

    streams.sleep, streams.step = at_once, step
    await streams.control(SHOP, "start", 5000)
    await asyncio.wait_for(again.wait(), 5)
    assert streams.stream(SHOP).running
    await streams.stop(SHOP)

    async def forever(_: float) -> None:
        waiting.set()
        await asyncio.Event().wait()

    calls.clear()
    streams.sleep = forever
    await streams.control(SHOP, "start", 5000)
    await asyncio.wait_for(waiting.wait(), 5)
    assert (await streams.control(SHOP, "reset", 50)).running is False


async def test_a_paused_check_is_not_an_error(api: Api) -> None:
    async def cancelled() -> None:
        with recorder.run("check_order", part="api"):
            raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        await cancelled()
    await recorder.flush()
    async with api.app.state.sessions() as session:
        stored = await session.scalar(select(Span).where(Span.name == "check_order"))
    assert stored.error is None and not observability.failed(stored)
    # As stored before.
    async with api.app.state.sessions() as session:
        (await session.get(Span, stored.id)).error = "cancelled"
        await session.commit()
    seen = (await api.client.get(f"{V1}/observability")).json()
    assert seen["errors"] == 0 and seen["failed"] == [], seen["failed"]


async def test_the_cap_takes_page_requests_first_and_never_todays_model_calls(api: Api, monkeypatch) -> None:
    now = datetime.now(UTC).replace(hour=12)
    async with api.app.state.sessions() as session:
        for minutes, name in enumerate(["ai_call", "save", "save", "api_request", "api_request"]):
            at = now - timedelta(minutes=60 - minutes)
            session.add(Span(trace_id=name, name=name, part="api", started_at=at, duration_ms=1))
        await session.commit()

    async def kept(cap: int) -> list[str]:
        monkeypatch.setattr(heartbeat, "SPAN_ROWS", cap)
        await api.app.state.heartbeat.tidy(now)
        async with api.app.state.sessions() as session:
            return list(await session.scalars(select(Span.name).order_by(Span.started_at)))

    assert await kept(3) == ["ai_call", "save", "save"]
    assert await kept(1) == ["ai_call"]
    assert await kept(0) == ["ai_call"]


async def count(api: Api, table: type, slug: str = SHOP) -> int:
    async with api.app.state.sessions() as session:
        mine = (await business(session, slug)).id
        return await session.scalar(select(func.count(table.id)).where(table.workspace_id == mine))


async def age_orders(api: Api, days: int) -> None:
    async with api.app.state.sessions() as session:
        for one in await session.scalars(select(StreamDecision)):
            one.created_at -= timedelta(days=days)
        await session.commit()


async def visit(api: Api, templates: list[SeedTemplate]) -> None:
    """A visitor's order by hand and two from the replay."""
    rows = next(t for t in templates if t.slug == SHOP).stream[:1]
    assert (await api.client.post(f"{V1}/workspaces/{SHOP}/score", json={"rows": rows})).status_code == 200
    for _ in range(2):
        await api.app.state.streams.step(SHOP)
    await recorder.flush()


async def test_an_idle_demo_goes_back_to_its_seed_and_its_week_is_this_week(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    position = (await api.app.state.streams.state(SHOP)).position
    kept = await count(api, Activity)
    await age_orders(api, days=2)
    await visit(api, templates)
    streams = api.app.state.streams

    # An hour after the visitor, unless somebody watches.
    later = 1.1 / 24
    queue = streams.subscribe(SHOP)
    assert await move(api, later) is None
    streams.unsubscribe(SHOP, queue)
    assert await move(api, later) == SHOP
    assert await names_by_time(api) == seeded
    assert await count(api, Activity) == kept
    assert (await streams.state(SHOP)).position == position
    async with api.app.state.sessions() as session:
        newest = await session.scalar(select(func.max(StreamDecision.created_at)))
    age = datetime.now(UTC) + timedelta(days=later) - newest.replace(tzinfo=UTC)
    assert timedelta() <= age < timedelta(days=1)
    assert await move(api, later) is None


async def test_start_again_keeps_the_seeded_week(api: Api, templates: list[SeedTemplate]) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    position = (await api.app.state.streams.state(SHOP)).position
    await visit(api, templates)
    queue = api.app.state.streams.subscribe(SHOP)
    reply = await api.client.post(f"{V1}/workspaces/{SHOP}/stream/control", json={"action": "reset"})
    assert reply.json()["position"] == position
    # The position is not 0, so this line is how an open page learns that its orders are gone.
    heard = [queue.get_nowait() for _ in range(queue.qsize())]
    assert "replay_reset" in [data.get("kind") for name, data in heard if name == "activity_added"]
    api.app.state.streams.unsubscribe(SHOP, queue)
    assert await names_by_time(api) == seeded
    await api.app.state.streams.step(SHOP)
    names = await names_by_time(api)
    assert len(names) == len(set(names)) == len(seeded) + 1


async def test_start_again_is_limited(settings: Settings, gpu: GpuClient) -> None:
    settings.rate_limit_scores_per_15m = 1
    async with running(settings, gpu) as api:
        path = f"{V1}/workspaces/{SHOP}/stream/control"
        assert (await api.client.post(path, json={"action": "reset"})).status_code == 200
        assert (await api.client.post(path, json={"action": "reset"})).status_code == 429


async def test_putting_a_demo_back_removes_orders_that_are_none_of_its_own(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    await api.app.state.streams.step(SHOP)
    async with api.app.state.sessions() as session:
        stranger = (await session.scalars(select(StreamDecision))).all()[-1]
        copy = {c.name: getattr(stranger, c.name) for c in StreamDecision.__table__.columns}
        now = datetime.now(UTC)
        copy |= {"id": uuid.uuid4(), "external_row_id": "BUY NOW", "created_at": now}
        session.add(StreamDecision(**copy))
        await session.flush()
        session.add(
            Delivery(
                workspace_id=stranger.workspace_id,
                decision_id=copy["id"],
                app="practice_orders",
                title="t",
                body="b",
                payload={},
            )
        )
        await session.commit()
    own = await names_by_time(api)
    await restore_idle(
        api.app.state.sessions, DATASETS_DIR, datetime.now(UTC) + timedelta(hours=2), api.app.state.workflows
    )
    assert await names_by_time(api) == [name for name in own if name != "BUY NOW"] != seeded


async def test_a_demo_holds_a_ceiling_of_orders_beside_its_seed(
    api: Api, templates: list[SeedTemplate], monkeypatch
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    monkeypatch.setattr(replay_rows, "CEILING_ROWS", 2)
    await visit(api, templates)
    await api.client.post(
        f"{V1}/workspaces/{SHOP}/score",
        json={"rows": next(t for t in templates if t.slug == SHOP).stream[:1]},
    )
    names = await names_by_time(api)
    assert names[: len(seeded)] == seeded and len(names) == len(seeded) + 2
    assert await count(api, WorkspaceRow) > 0


class Away:
    def keys(self, prefix: str) -> list[str]:
        return []

    def get(self, key: str) -> bytes:
        raise ConnectionError

    def put(self, key: str, body: bytes) -> None:
        raise ConnectionError

    def delete(self, key: str) -> None:
        raise ConnectionError


async def test_orders_are_checked_while_the_file_store_is_away(
    settings: Settings, templates: list[SeedTemplate]
) -> None:
    worker = Worker(CalibratedHybridFallbackEngine(), CheckpointStore(Away()))
    async with running(settings, GpuClient([tier("primary", worker)], score_timeout_s=3.0)) as api:
        rows = next(t for t in templates if t.slug == OTHER).stream[:1]
        reply = await api.client.post(f"{V1}/workspaces/{OTHER}/score", json={"rows": rows})
        assert reply.status_code == 200, reply.text
        assert worker.unpersisted


async def test_token_factory_that_hangs_at_the_start_holds_nothing_up_and_is_tried_each_minute(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory, monkeypatch
) -> None:
    llm = token_factory.llm()
    answers = llm.connect
    tries: list[int] = []

    async def hangs() -> bool:
        tries.append(1)
        await asyncio.Event().wait()

    pages: list[int] = []
    llm.connect = hangs
    monkeypatch.setattr(main, "START_CONNECT_S", 0.05)
    async with running(settings, gpu, llm) as api:
        health = api.app.state.health
        now = datetime.now(UTC)

        async def refuses() -> bool:
            return False

        llm.connect = refuses
        async with api.app.state.sessions() as session:
            ai = next(p for p in await health.parts(session, now) if p.part == "ai")
        assert ai.detail == NO_ANSWER
        # What needs a model says the same: a key is set, so "not connected" would be the wrong cause.
        with pytest.raises(LlmUnavailable, match=NO_ANSWER):
            llm.model("fast")

        # A page that finds nothing stored does not wait as long as the heartbeat does.
        async def hangs_for_a_page() -> bool:
            # Asked beside the other parts, in a task of its own.
            await asyncio.sleep(0.1)  # the database's own probe is done by now
            pages.append(held())
            return await hangs()

        llm.connect, health.ai = hangs_for_a_page, None
        async with api.app.state.sessions() as session:
            await session.execute(delete(HealthSample))
            await session.commit()
        async with asyncio.timeout(10), api.app.state.sessions() as session:
            await health.parts(session, now)
        assert pages == [0]
        llm.connect = answers
        await health.check(now + timedelta(seconds=61))
        assert llm.connected


async def test_a_week_that_has_moved_is_still_the_seed_when_started_again(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    await age_orders(api, days=2)
    assert await move(api, 1.1 / 24) == SHOP
    await visit(api, templates)
    await api.client.post(f"{V1}/workspaces/{SHOP}/stream/control", json={"action": "reset"})
    assert await names_by_time(api) == seeded


async def test_a_run_that_waits_for_a_person_keeps_the_demo_as_it_is(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    await age_orders(api, days=2)
    async with api.app.state.sessions() as session:
        mine = (await business(session, SHOP)).id
        session.add(
            WorkflowRun(
                workspace_id=mine,
                kind="improve_models",
                status="needs_you",
                trigger="button",
                actor_kind="system",
                settings={},
                steps=[],
                trace_id=uuid.uuid4().hex,
            )
        )
        await session.commit()
    before = await names_by_time(api)
    assert await move(api, 1.1 / 24) is None
    assert await names_by_time(api) == before


async def test_a_teams_own_copy_has_its_own_ceiling(api: Api, monkeypatch) -> None:
    for _ in range(3):
        await api.app.state.streams.step(OTHER)
    monkeypatch.setattr(replay_rows, "CEILING_ROWS", 0)
    monkeypatch.setattr(replay_rows, "OWN_CEILING_ROWS", 2)
    async with api.app.state.sessions() as session:
        mine = await business(session, OTHER)
        mine.owner_guest_hash = "somebody"
        await replay_rows.drop_old(session, mine, 0, datetime.now(UTC))
        await session.commit()
    assert await count(api, StreamDecision, OTHER) == 2


async def test_start_again_keeps_todays_model_calls_and_workflow_runs(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    await visit(api, templates)
    now = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        mine = (await business(session, SHOP)).id
        order = (await session.scalars(select(StreamDecision).order_by(StreamDecision.created_at))).all()[-1]
        run = WorkflowRun(
            workspace_id=mine,
            kind="improve_models",
            status="done",
            trigger="button",
            actor_kind="system",
            settings={},
            steps=[],
            trace_id=order.trace_id,
        )
        session.add(run)
        for name, age, of in (("ai_call", 0, order.id), ("ai_call", 2, order.id), ("shared_step", 0, None)):
            at = now - timedelta(days=age)
            session.add(
                Span(
                    trace_id=order.trace_id,
                    decision_id=of,
                    name=name,
                    part="api",
                    started_at=at,
                    duration_ms=age,
                )
            )
        await session.commit()
    await api.client.post(f"{V1}/workspaces/{SHOP}/stream/control", json={"action": "reset"})
    async with api.app.state.sessions() as session:
        names = select(Span.name, Span.duration_ms).where(Span.name.in_(("ai_call", "shared_step")))
        assert sorted((await session.execute(names)).all()) == [("ai_call", 0), ("shared_step", 0)]


async def test_an_order_trimmed_in_a_teams_own_copy_keeps_its_record(api: Api, monkeypatch) -> None:
    for _ in range(3):
        await api.app.state.streams.step(SHOP)

    async def lines() -> list[str]:
        async with api.app.state.sessions() as session:
            return sorted(await session.scalars(select(Activity.kind)))

    before = await lines()
    assert before
    monkeypatch.setattr(replay_rows, "OWN_CEILING_ROWS", 0)
    async with api.app.state.sessions() as session:
        mine = await business(session, SHOP)
        mine.owner_guest_hash = "somebody"
        await replay_rows.drop_old(session, mine, 0, datetime.now(UTC))
        await session.commit()
    assert await count(api, StreamDecision) == 0 and await lines() == before


async def test_the_model_list_may_take_longer_than_the_other_parts(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory, monkeypatch
) -> None:
    llm = token_factory.llm()

    async def refuses() -> bool:
        return False

    async def takes_a_while() -> bool:
        await asyncio.sleep(0.15)
        return True

    llm.connect = refuses
    async with running(settings, gpu, llm) as api:
        monkeypatch.setattr(health_service, "LIMIT_S", 0.1)
        llm.connect = takes_a_while
        api.app.state.health.ai = None
        await api.app.state.health.check(datetime.now(UTC))
        assert api.app.state.health.ai[1].state == "running"


async def test_nobody_is_removed_with_a_team_they_joined_while_it_was_being_left(
    api: Api, monkeypatch
) -> None:
    boss, friend = browser(api), browser(api)
    await sign_up(boss, "boss@shop.test")
    templates = load_templates(DATASETS_DIR)
    await add_business(boss, templates, "corner_shop")
    token = (await boss.post(f"{V1}/team/invites", json={"role": "viewer"})).json()["token"]
    end_work = api.app.state.end_work

    async def joins_meanwhile(slug: str) -> None:
        assert held() == 0, "nothing is held while a replay is waited for"
        body = {"email": "friend@shop.test", "password": PASSWORD, "name": "Friend", "token": token}
        assert (await friend.post(f"{V1}/auth/join", json=body)).status_code == 200
        await end_work(slug)

    api.app.state.end_work = joins_meanwhile
    reply = await boss.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
    assert reply.status_code == 409, reply.text
    async with api.app.state.sessions() as session:
        assert await session.scalar(select(func.count(User.id))) == 2


async def test_no_connection_waits_while_an_own_ai_sits_its_exam(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory
) -> None:
    """The exam's questions go out side by side, each in a task of its own, which the guard of `conftest`
    does not see: the connections are counted here."""
    seen: list[int] = []

    def answer(body: dict) -> dict:
        seen.append(held())
        return {"content": TOPICS[0]}

    token_factory.replies = [answer] * 500
    async with running(settings, gpu, token_factory.llm()) as api:
        # The ready-made AIs are being fetched in the background; their connections are not the exam's.
        await asyncio.gather(*api.app.state.own.tasks)
        client = browser(api)
        own = await make(client)
        run = (await train(client, own, ways=["instructions"], rounds=1))["id"]
        found = await until(client, run, "done", "failed", "needs_you")
        assert steps(found)["sit_exam"]["status"] == "done", found
        assert seen and set(seen) == {0}, seen


async def test_a_token_from_hugging_face_is_asked_about_with_no_connection_held(
    settings: Settings, gpu: GpuClient
) -> None:
    settings.secrets_key = SecretStr(Fernet.generate_key().decode())
    hub = httpx.MockTransport(lambda _: httpx.Response(200, json={"name": "shop"}))
    async with running(settings, gpu, hub_http=httpx.AsyncClient(transport=hub)) as api:
        client = browser(api)
        await sign_up(client, "boss@shop.test")
        reply = await client.put(f"{V1}/team/hugging-face", json={"token": "hf_not_a_real_token"})
        assert reply.status_code == 200, reply.text


async def test_removals_need_only_one_connection(settings: Settings, gpu: GpuClient, monkeypatch) -> None:
    def one(url: str):
        return create_async_engine(url, pool_size=1, max_overflow=0, pool_timeout=2)

    monkeypatch.setattr(main, "make_engine", one)
    async with running(settings, gpu) as api:
        client = browser(api)
        await sign_up(client, "boss@shop.test")
        templates = load_templates(DATASETS_DIR)
        await add_business(client, templates, "corner_shop")
        await add_business(client, templates, "second_shop")
        own = await make(client, "corner_shop")
        await make(client, "second_shop")  # still there when its last member leaves
        async with api.app.state.sessions() as session:
            mine = (await business(session, "corner_shop")).id
            run = WorkflowRun(
                workspace_id=mine,
                own_ai_id=uuid.UUID(own),
                kind="train_own_ai",
                status="needs_you",
                trigger="button",
                actor_kind="system",
                settings={"state": {}},
                steps=[],
                trace_id=uuid.uuid4().hex,
            )
            session.add(run)
            await session.commit()
            run_id = run.id
        reply = await client.post(f"{V1}/workflow-runs/{run_id}/answer", json={"go": False})
        assert reply.status_code == 200, reply.text
        assert (await client.delete(f"{V1}/workspaces/corner_shop")).status_code == 204
        left = await client.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
        assert left.status_code == 200, left.text
