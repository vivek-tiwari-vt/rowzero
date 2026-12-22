"""The recorder and the request record: nesting, errors, the buffer and what reaches the log."""

import asyncio
import json
import logging
import uuid

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select

from app.models.entities import Span
from app.services import logs
from app.services.nebius_llm import LlmUnavailable
from app.services.tracing import BUFFER_CAP, Recorder, current_trace_id, describe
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
