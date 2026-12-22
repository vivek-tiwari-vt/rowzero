"""The recorder and the request record: nesting, errors, the buffer and what reaches the log."""

import asyncio
import json
import logging
import time
import uuid

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select

from app.models.entities import Span, StreamDecision, Workspace
from app.schemas.seed import SeedTemplate
from app.services import logs, tracing
from app.services.nebius_llm import LlmUnavailable
from app.services.tracing import BUFFER_CAP, Recorder, current_trace_id, describe, recorder
from app.services.workflows.engine import NeedsYou, Skip, Stopped
from tests.conftest import Api


def by_name(recorder: Recorder) -> dict[str, dict]:
    return {row["name"]: row for row in recorder.buffer}


async def test_steps_nest_across_await_tasks_and_threads() -> None:
    recorder = Recorder()

    def in_thread() -> None:
        with recorder.step("save", part="database"):
            pass

    async def in_task() -> None:
        with recorder.step("price_fixes", part="api"):
            await asyncio.sleep(0)

    with recorder.run("check_order", part="api") as run:
        with recorder.step("ask_model", part="model"):
            await asyncio.create_task(in_task())
            await asyncio.to_thread(in_thread)
            recorder.add_step("model_compute", "model", 5.0, engine="test")
        run.decision_id = uuid.uuid4()

    rows = by_name(recorder)
    assert {rows[name]["parent_id"] for name in ("price_fixes", "save", "model_compute")} == {
        rows["ask_model"]["id"]
    }
    assert rows["ask_model"]["parent_id"] == rows["check_order"]["id"]
    assert rows["check_order"]["parent_id"] is None
    assert {row["trace_id"] for row in recorder.buffer} == {run.trace_id}
    assert {row["decision_id"] for row in recorder.buffer} == {run.decision_id}
    assert current_trace_id() is None


trees = st.recursive(st.just([]), lambda children: st.lists(children, max_size=4), max_leaves=20)


@given(trees)
def test_the_steps_inside_a_step_add_up_to_no_more_than_it(tree: list) -> None:
    recorder = Recorder()

    def walk(children: list) -> None:
        for child in children:
            with recorder.step("save", part="database"):
                walk(child)

    with recorder.run("check_order", part="api"):
        walk(tree)
    for row in recorder.buffer:
        inside = sum(other["duration_ms"] for other in recorder.buffer if other["parent_id"] == row["id"])
        assert inside <= row["duration_ms"] + 1e-6


def test_an_error_is_recorded_cut_short_and_raised_again() -> None:
    recorder = Recorder()
    with pytest.raises(KeyError), recorder.run("check_order", part="api"):
        with recorder.step("save", part="database"):
            raise KeyError("x" * 500)
    for row in recorder.buffer:
        assert row["error"].startswith("KeyError: 'xxx") and len(row["error"]) == 200


@pytest.mark.parametrize("early_end", [NeedsYou({}), Skip("Not asked for."), Stopped()])
def test_a_question_a_skip_and_a_stop_are_not_errors(early_end: Exception) -> None:
    recorder = Recorder()
    with pytest.raises(type(early_end)), recorder.run("workflow", part="api"):
        with recorder.step("workflow_step", part="api"):
            raise early_end
    assert [row["error"] for row in recorder.buffer] == [None, None]


def test_a_message_that_may_repeat_what_was_sent_is_not_kept() -> None:
    error = LlmUnavailable("400: your prompt 'SECRET' is too long", for_record="BadRequestError (400)")
    assert describe(error) == "LlmUnavailable: BadRequestError (400)"


async def test_nothing_is_recorded_outside_a_run_or_after_it_ends() -> None:
    recorder = Recorder()
    with recorder.step("save", part="database") as step:
        step.set(rows=1)
    recorder.add_step("model_compute", "model", 1.0)
    assert recorder.buffer == []

    ended = asyncio.Event()

    async def outlives_the_run() -> None:
        await ended.wait()
        with recorder.step("save", part="database"):
            assert current_trace_id() is None

    with recorder.run("api_request", part="api"):
        task = asyncio.create_task(outlives_the_run())
    ended.set()
    await task
    assert [row["name"] for row in recorder.buffer] == ["api_request"]


def test_the_buffer_stops_at_its_cap_and_counts_what_it_dropped() -> None:
    recorder = Recorder()
    for _ in range(BUFFER_CAP + 7):
        with recorder.run("check_order", part="api"):
            pass
    assert (len(recorder.buffer), recorder.dropped) == (BUFFER_CAP, 7)


def test_a_log_line_is_json_and_carries_the_trace_id(capsys: pytest.CaptureFixture) -> None:
    logs.setup()
    recorder = Recorder()
    with recorder.run("check_order", part="api") as run:
        try:
            raise ValueError("SECRET-ROW")
        except ValueError:
            logging.getLogger("app.test").info("checked", exc_info=True)
    line = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert line["trace_id"] == run.trace_id and line["message"] == "checked" and line["level"] == "info"
    assert line["traceback"] and line["error"].startswith("ValueError")


async def test_each_request_is_recorded_by_its_route_pattern(api: Api) -> None:
    await api.client.get("/api/v1/workspaces/fintech_checkout?secret=1")
    await api.client.get("/api/v1/health")
    await api.client.get("/api/v1/no/such/address")
    listed = (await api.client.get("/api/v1/observability")).json()
    assert listed["requests"] == 2
    async with api.app.state.sessions() as session:
        spans = list(await session.scalars(select(Span).order_by(Span.started_at)))
    assert [span.attributes["route"] for span in spans[:2]] == ["/workspaces/{slug}", "unmatched"]
    assert spans[0].attributes == {"route": "/workspaces/{slug}", "method": "GET", "status": 200}


async def test_a_name_or_part_outside_the_lists_is_refused_where_it_is_written() -> None:
    recorder = Recorder()
    with pytest.raises(ValueError, match="StepName"), recorder.run("chek_order", part="api"):
        pass
    with pytest.raises(ValueError, match="Part"), recorder.step("save", part="disk"):
        pass
    assert recorder.buffer == []


async def test_a_step_that_is_cancelled_is_not_a_success() -> None:
    recorder = Recorder()
    with pytest.raises(TimeoutError), recorder.run("check_order", part="api"):
        async with asyncio.timeout(0.01):
            with recorder.step("ai_call", part="ai"):
                await asyncio.sleep(0.19)
    steps = by_name(recorder)
    # The step that was cut off did not fail itself; the run that ran out of time did.
    assert steps["ai_call"]["error"] is None and steps["check_order"]["error"].startswith("TimeoutError")


async def stored(api: Api) -> list[Span]:
    async with api.app.state.sessions() as session:
        return list(await session.scalars(select(Span)))


def one_step(recorder: Recorder) -> None:
    with recorder.run("check_order", part="api"):
        pass


async def test_a_batch_that_cannot_be_written_is_dropped_after_one_retry(
    caplog: pytest.LogCaptureFixture,
) -> None:
    tried: list[int] = []

    def broken() -> None:
        tried.append(1)
        raise OSError("no database")

    recorder = Recorder()
    recorder.sessions, recorder.writing = broken, asyncio.Lock()
    one_step(recorder)
    await recorder.flush()
    assert (len(tried), recorder.buffer) == (2, [])
    assert [record.message for record in caplog.records] == ["1 steps could not be written and were dropped"]


async def test_steps_are_written_in_the_background_and_on_shutdown(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    recorder = Recorder()
    recorder.start(api.app.state.sessions)
    one_step(recorder)
    await recorder.stop()
    assert len(await stored(api)) == 1

    monkeypatch.setattr(tracing, "FLUSH_S", 0.01)
    recorder.start(api.app.state.sessions)
    one_step(recorder)
    for _ in range(100):
        if len(await stored(api)) == 2:
            break
        await asyncio.sleep(0.01)
    assert len(await stored(api)) == 2
    await recorder.stop()


async def test_the_worker_is_sent_the_trace_id(api: Api) -> None:
    sent: list[str | None] = []
    http = api.app.state.gpu.tiers[0].http

    async def seen(request) -> None:
        sent.append(request.headers.get("x-trace-id"))

    http.event_hooks["request"].append(seen)
    with tracing.recorder.run("check_order", part="api") as run:
        await api.app.state.gpu.health()
    await api.app.state.gpu.health()
    assert sent == [run.trace_id, None]


async def test_assets_and_event_streams_are_not_recorded(api: Api) -> None:
    async def app(scope, receive, send) -> None:
        kind = b"text/event-stream" if scope["path"].endswith("events") else b"text/plain"
        await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", kind)]})
        await send({"type": "http.response.body", "body": b""})

    async def nothing(*_: object) -> None:
        pass

    middleware = tracing.RecordRequests(app, prefix="/api/v1")
    for path in ("/api/v1/assets/x.png", "/api/v1/events", "/api/v1/plain"):
        await middleware({"type": "http", "method": "GET", "path": path}, nothing, nothing)
    await tracing.recorder.flush()
    assert len(await stored(api)) == 1


async def test_a_request_line_has_status_and_time_and_an_unexpected_error_has_its_trace_id(
    api: Api, capsys: pytest.CaptureFixture
) -> None:
    logs.setup()

    @api.app.get("/api/v1/broken")
    async def broken() -> None:
        raise ValueError("boom")

    with pytest.raises(ValueError, match="boom"):
        await api.client.get("/api/v1/broken")
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    failed = next(line for line in lines if line["level"] == "error")
    request = next(line for line in lines if line["message"] == "request")
    assert failed["trace_id"] == request["trace_id"] is not None
    assert request["status"] == 500 and request["ms"] >= 0 and request["route"] == "/api/v1/broken"


async def test_the_work_done_for_a_business_is_recorded_under_it(
    api_with_llm: Api, token_factory, templates
) -> None:
    api = api_with_llm
    row = next(t for t in templates if t.slug == "fintech_checkout").stream[0]
    scored = await api.client.post("/api/v1/workspaces/fintech_checkout/score", json={"rows": [row]})
    assert scored.status_code == 200
    token_factory.replies = [{"content": '{"label": "x", "confidence": 1}'}] * 200
    run = await api.client.post("/api/v1/workspaces/fintech_checkout/arena/run", json={})
    assert run.status_code == 200
    await tracing.recorder.flush()
    spans = await stored(api)
    async with api.app.state.sessions() as session:
        business = await session.scalar(select(Workspace.id).where(Workspace.slug == "fintech_checkout"))
    calls = [span for span in spans if span.name in ("ai_call", "model_compute")]
    assert {span.name for span in calls} == {"ai_call", "model_compute"}
    assert {span.workspace_id for span in calls} == {business}
    async with api.app.state.sessions() as session:
        order = await session.scalar(select(StreamDecision.id).where(StreamDecision.workspace_id == business))
    assert await tracing.recorder.business_of({"decision_id": str(order)}) == business
    assert await tracing.recorder.business_of({"slug": "no_such"}) is None


async def test_a_request_without_steps_is_filed_under_its_business(
    api: Api, templates: list[SeedTemplate]
) -> None:
    async with api.app.state.sessions() as session:
        mine = Workspace(
            slug="mine",
            name="Mine",
            value_at_risk_column="amount",
            schema_profile={},
            controllable_levers=[],
            owner_guest_hash="somebody else",
        )
        session.add(mine)
        await session.commit()
    order = await api.client.post(
        "/api/v1/workspaces/fintech_checkout/stream/control", json={"action": "pause"}
    )
    assert order.status_code == 200
    for address in ("workspaces/mine", "decisions/not-an-id", "workspaces/nobody"):
        assert (await api.client.get(f"/api/v1/{address}")).status_code in (404, 422)
    await api.client.get("/api/v1/workspaces/fintech_checkout/apps")
    scored = await api.client.post(
        "/api/v1/workspaces/fintech_checkout/score", json={"rows": templates[0].stream[:1]}
    )
    await api.client.get(f"/api/v1/decisions/{scored.json()['decisions'][0]['id']}")
    await recorder.flush()
    async with api.app.state.sessions() as session:
        stored = list(await session.scalars(select(Span).where(Span.name == "api_request")))
        demo = await session.scalar(select(Workspace.id).where(Workspace.slug == "fintech_checkout"))
    by_route = {(row.attributes["route"], row.attributes["status"]): row.workspace_id for row in stored}
    assert by_route["/workspaces/{slug}/apps", 200] == demo
    # An id that is no UUID names no business; that is not an error.
    assert by_route["/decisions/{decision_id}", 422] is None
    assert by_route["/decisions/{decision_id}", 200] == demo
    private = [row for row in stored if row.workspace_id == mine.id]
    assert [row.attributes["status"] for row in private] == [404]
    # Who may not see the business does not see the request either.
    seen = await api.client.get("/api/v1/observability")
    assert not [run for run in seen.json()["slowest"] if run["workspace_slug"] == "mine"]
    assert (await api.client.get(f"/api/v1/runs/{private[0].trace_id}")).status_code == 404


async def test_finding_a_requests_business_is_not_counted_in_its_time(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    found = recorder.business_of
    asked_at = []

    async def slow(path_params: dict) -> uuid.UUID | None:
        asked_at.append(time.perf_counter())
        await asyncio.sleep(0.05)
        return await found(path_params)

    monkeypatch.setattr(recorder, "business_of", slow)
    began = time.perf_counter()
    assert (await api.client.get("/api/v1/workspaces/fintech_checkout/automations")).status_code == 200
    await recorder.flush()
    [request] = [span for span in await stored(api) if span.name == "api_request"]
    # Compared with when the search began, not with a number of milliseconds: a busy machine is slow.
    assert request.workspace_id and request.duration_ms <= (asked_at[0] - began) * 1000
