"""Whole runs through the app: the models kept fresh, the waiting list, the health round, and the starts."""

import asyncio
import csv
import io
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import OwnAi, StreamDecision, TrainedModel, WorkflowRun, Workspace
from app.services.gpu_client import GpuClient
from app.services.workflows import REGISTRY, Context, Kind
from app.services.workshop import live
from app.services.workshop.models import NAME_FAMILIES
from app.services.workshop.pool import collect
from app.services.workspaces import active_policy
from tests.conftest import Api, running
from worker import Worker

V1 = "/api/v1"
HOSPITAL = "clinical_readmission"
BASE = f"{V1}/workspaces/{HOSPITAL}"


async def finished(api: Api, run_id: str) -> dict[str, Any]:
    """The run once its task has ended."""
    if task := api.app.state.workflows.tasks.get(uuid.UUID(run_id)):
        await task
    return (await api.client.get(f"{V1}/workflow-runs/{run_id}")).json()


async def start(api: Api, kind: str, base: str = BASE, **body: Any) -> dict[str, Any]:
    reply = await api.client.post(f"{base}/workflows/{kind}/run", json=body)
    assert reply.status_code == 202, reply.text
    return await finished(api, reply.json()["id"])


async def answer(api: Api, run: dict[str, Any], go: bool) -> dict[str, Any]:
    reply = await api.client.post(f"{V1}/workflow-runs/{run['id']}/answer", json={"go": go})
    assert reply.status_code == 200, reply.text
    return await finished(api, run["id"])


async def watch_until(queue: asyncio.Queue, step: str) -> list[dict[str, Any]]:
    """The run events up to the first that shows this step at work."""
    events = []
    while True:
        event, data = await queue.get()
        if event == "workflow_step":
            events.append(data)
            if any(s["name"] == step and s["status"] == "running" for s in data["steps"]):
                return events


async def approved_orders(api: Api) -> int:
    async with api.app.state.sessions() as session:
        return await session.scalar(
            select(func.count()).select_from(StreamDecision).where(StreamDecision.acted_at.is_not(None))
        )


def facts(run: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {step["name"]: step["facts"] for step in run["steps"]}


async def next_order(api: Api) -> StreamDecision:
    created = await api.app.state.streams.step(HOSPITAL)
    async with api.app.state.sessions() as session:
        return await session.get(StreamDecision, created.id)


async def test_the_models_are_kept_fresh_from_end_to_end(api: Api) -> None:
    for _ in range(5):
        await next_order(api)
    # An order with values of its own, as a team's may have: it is tried, and how it ended is not known.
    async with api.app.state.sessions() as session:
        first = dict((await session.scalar(select(StreamDecision))).masked_payload)
    scored = await api.client.post(f"{BASE}/score", json={"rows": [first]})
    typed = {name: value * 1.5 if isinstance(value, float) else value for name, value in first.items()}
    async with api.app.state.sessions() as session:
        await session.execute(
            update(StreamDecision)
            .where(StreamDecision.id == uuid.UUID(scored.json()["decisions"][0]["id"]))
            .values(masked_payload=typed)
        )
        await session.commit()
    queue = api.app.state.streams.subscribe(HOSPITAL)
    made = await api.client.post(f"{BASE}/workflows/improve_models/run", json={})
    events = await watch_until(queue, "train_models")
    await next_order(api)  # arrives while the models train, so none of them has learned from it
    run = await finished(api, made.json()["id"])
    assert run["status"] == "needs_you", run
    found = facts(run)
    assert found["collect_rows"]["exam"] == 150
    assert found["make_rows"]["used"] in (True, False)
    assert found["train_models"]["done"] == found["train_models"]["total"] > 0
    assert "nvidia_tabular" not in found["train_models"]["families"]
    # Of the five orders answered before the run, four are learned from; the newest and the later one are tried.
    trial = found["trial_run"]
    assert (trial["orders"], trial["known"]) == (3, 2) and trial["right_after"] == trial["right_before"] == 2
    offered = {(o["job"], o["target"]) for o in found["go_live"]["live"]}
    assert offered and len(offered) + len(found["go_live"]["kept"]) == len(found["compare_models"]["picked"])

    # Every step was seen starting and ending, in order.
    while not queue.empty():
        event, data = queue.get_nowait()
        if event == "workflow_step":
            events.append(data)
    names = [step["name"] for step in run["steps"]]
    seen = [
        next((s["name"] for s in e["steps"] if s["status"] in ("running", "needs_you")), None) for e in events
    ]
    order = [name for i, name in enumerate(seen) if name and (i == 0 or seen[i - 1] != name)]
    assert order == names[: names.index("go_live") + 1]

    assert next(o for o in found["go_live"]["live"] if o["job"] == "problem")["family"] != "stand_in"
    before = (await api.client.get(f"{BASE}/models")).json()
    assert all(board["live_id"] is None for board in before["boards"])
    run = await answer(api, run, go=True)
    assert run["status"] == "done", run
    assert facts(run)["report"]["summary"]["live"] == len(offered)
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    live = {(b["job"], b["target"]): b["live_id"] for b in boards if b["live_id"]}
    assert set(live) == offered

    problem = next(b for b in boards if b["job"] == "problem")
    model = next(m for m in problem["models"])
    if not problem["live_id"]:
        reply = await api.client.post(
            f"{BASE}/models/live",
            json={"job": "problem", "target": problem["target"], "model_id": model["id"]},
        )
        assert reply.status_code == 200, reply.text
    assert (await api.client.get(f"{V1}/runs/{run['trace_id']}")).status_code == 200
    order = await next_order(api)
    assert model["family"] != "stand_in"
    assert order.engine_used == f"trained:{model['family']}:v{model['number']}"
    lines = (await api.client.get(f"{V1}/activity", params={"kind": "model_went_live"})).json()["items"]
    assert lines
    differs = await api.client.get(f"{V1}/activity", params={"kind": "model_refit_differs"})
    assert differs.json()["items"] == []

    row = order.masked_payload
    said = await api.client.post(f"{V1}/models/{model['id']}/predict", json={"row": row})
    assert said.status_code == 200, said.text
    assert said.json()["answer"] == order.predicted_class

    data = (await api.client.get(f"{BASE}/data")).json()
    [version] = data["versions"]
    # One order checked while the models trained, one since.
    assert version["kept"] == found["clean_rows"]["kept"] and data["new_since_last"] == 2
    table = await api.client.get(f"{V1}/data-versions/{version['id']}.csv")
    assert table.status_code == 200
    assert len(list(csv.reader(io.StringIO(table.text)))) == version["kept"] + 1

    # Scored on the exam rows, which the model never learned from, and compared with no other model's round.
    with_trained = facts(await start(api, "health_round"))["check_score"]
    assert with_trained["score"] == pytest.approx(model["exam"]["score"])

    back = await api.client.post(
        f"{BASE}/models/live", json={"job": "problem", "target": problem["target"], "model_id": None}
    )
    assert back.status_code == 200 and back.json()["boards"][0]["live_id"] is None
    built_in = facts(await start(api, "health_round"))["check_score"]
    assert built_in["last_score"] is None and built_in["change"] is None
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"


async def put_live(api: Api, job: str, family: str | None = None) -> dict[str, Any]:
    """The best model of a job made by a run, or the best of one family."""
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    board = next(b for b in boards if b["job"] == job)
    model = next(m for m in board["models"] if family in (None, m["family"]))
    body = {"job": job, "target": board["target"], "model_id": model["id"]}
    reply = await api.client.post(f"{BASE}/models/live", json=body)
    assert reply.status_code == 200, reply.text
    return model


async def test_trained_models_score_while_the_worker_is_down_and_corrections_wait(
    api: Api, gpu: GpuClient
) -> None:
    order = await next_order(api)
    run = await start(api, "improve_models")
    await answer(api, run, go=False)
    models = {job: await put_live(api, job) for job in ("problem", "new_kind")}
    what_if = {"row": order.masked_payload, "overrides": {}}
    first = (await api.client.post(f"{BASE}/what-if", json=what_if)).json()
    reply = await api.client.post(
        f"{V1}/decisions/{order.id}/feedback", json={"corrected_label": order.predicted_class}
    )
    assert reply.status_code == 200, reply.text
    assert models["problem"]["family"] != "stand_in"
    assert reply.json()["applies"] == "next_run"
    assert reply.json()["f1_before"] == reply.json()["f1_after"] < 1

    # A second run holds the new model against the live one, not against the built-in one.
    settings = {"is_on": True, "settings": {"made_up_per_problem": 0}}
    await api.client.put(f"{BASE}/workflows/improve_models", json=settings)
    second = await start(api, "improve_models", job="problem")
    assert facts(second)["make_rows"]["rows"] == 0
    # Five families and the reading model, checked once each way: none with made-up rows.
    assert facts(second)["train_models"]["fits"] == 10 * len(NAME_FAMILIES) + 5
    [judged] = facts(second)["final_exam"]["results"]
    assert judged["live"] == pytest.approx(models["problem"]["exam"]["score"])
    # A blend with a reading member still asks the worker for that member.
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(models["problem"]["id"]))
        assert "stand_in" not in stored.recipe.get("members", [])
    for tier in gpu.tiers:
        await tier.http.aclose()
    down = await api.client.post(f"{BASE}/what-if", json=what_if)
    assert down.status_code == 200, down.text
    assert down.json()["baseline"] == first["baseline"]
    assert down.json()["telemetry"]["tier"] == "trained"
    scored = await api.client.post(f"{BASE}/score", json={"rows": [order.masked_payload]})
    assert scored.status_code == 200, scored.text
    why = await api.client.post(f"{BASE}/why", json={"row": order.masked_payload})
    assert why.status_code == 200, why.text


async def test_two_starts_at_once_give_one_run_and_one_refusal(api: Api) -> None:
    path = f"{BASE}/workflows/health_round/run"
    replies = await asyncio.gather(api.client.post(path, json={}), api.client.post(path, json={}))
    assert sorted(r.status_code for r in replies) == [202, 409]
    [made] = [r for r in replies if r.status_code == 202]
    run = await finished(api, made.json()["id"])
    assert run["status"] == "done", run
    found = facts(run)
    assert found["check_parts"]["parts"]["model"] == "running"
    assert 0 < found["check_score"]["score"] <= 100 and found["check_score"]["last_score"] is None
    assert found["test_recovery"]["zero_loss"] is True
    again = await start(api, "health_round")
    assert facts(again)["check_score"]["change"] == 0
    refused = await api.client.post(f"{BASE}/workflows/train_own_ai/run", json={})
    assert refused.status_code == 422


async def test_a_no_and_the_stop_switch_leave_everything_as_it_was(api: Api) -> None:
    for _ in range(12):
        await next_order(api)
    run = await start(api, "clear_queue")
    assert run["status"] == "needs_you", run
    waiting = facts(run)["find_waiting"]["waiting"]
    assert waiting > 0
    busy = await api.client.post(f"{BASE}/workflows/clear_queue/run", json={})
    assert busy.status_code == 409
    run = await answer(api, run, go=False)
    assert run["status"] == "stopped"
    assert [s["status"] for s in run["steps"]] == ["done", "done", "skipped", "skipped"]
    twice = await api.client.post(f"{V1}/workflow-runs/{run['id']}/answer", json={"go": True})
    assert twice.status_code == 409

    await api.client.put(f"{BASE}/stop", json={"is_stopped": True})
    run = await start(api, "clear_queue", finish_alone=True)
    assert run["status"] == "needs_you", run
    assert (await answer(api, run, go=True))["status"] == "needs_you"
    await api.client.put(f"{BASE}/stop", json={"is_stopped": False})
    run = await answer(api, run, go=True)
    assert run["status"] == "done", run["steps"]
    started = facts(run)["start_fixes"]
    plan = facts(run)["plan_fixes"]
    assert started["started"] == len(plan["chosen"]) > 0 and started["cost_usd"] <= plan["budget_usd"]
    assert facts(await start(api, "clear_queue"))["find_waiting"]["waiting"] == waiting - started["started"]


async def test_workflows_start_after_corrections_after_orders_and_every_few_hours(api: Api) -> None:
    async def change(kind: str, **settings: Any) -> None:
        body = {"is_on": True, "settings": settings}
        reply = await api.client.put(f"{BASE}/workflows/{kind}", json=body)
        assert reply.status_code == 200, reply.text

    async def runs() -> list[tuple[str, str]]:
        async with api.app.state.sessions() as session:
            found = await session.scalars(select(WorkflowRun).order_by(WorkflowRun.created_at))
            return [(run.kind, run.trigger) for run in found]

    async def beat(now: datetime) -> None:
        await api.app.state.heartbeat.beat(now)
        await asyncio.gather(*api.app.state.workflows.tasks.values())

    now = datetime.now(UTC)
    # A demo business runs nothing on a schedule, however long it waits.
    await beat(now + timedelta(days=2))
    assert await runs() == []
    await change("improve_models", after_corrections=2)
    await change("clear_queue", after_orders=5)
    orders = [await next_order(api) for _ in range(4)]
    await beat(now)
    assert await runs() == []
    for order in orders[:2]:
        await api.client.post(
            f"{V1}/decisions/{order.id}/feedback", json={"corrected_label": order.predicted_class}
        )
    await next_order(api)
    await beat(now)
    # Both are due; one run per business, so the other waits for the first to be answered.
    assert await runs() == [("improve_models", "corrections")]
    listed = (await api.client.get(f"{BASE}/workflow-runs")).json()
    await answer(api, listed[0], go=False)
    await beat(now)
    # Both began at the same `now`, so their order says nothing.
    assert sorted(await runs()) == [("clear_queue", "orders"), ("improve_models", "corrections")]

    mine = await api.client.post(
        f"{V1}/workspaces",
        json=own_business(),
    )
    assert mine.status_code == 201, mine.text
    slug = mine.json()["workspace"]["slug"]

    async def of_mine() -> list[str]:
        listed = (await api.client.get(f"{V1}/workspaces/{slug}/workflow-runs")).json()
        return [run["trigger"] for run in listed]

    await beat(now)
    await beat(now + timedelta(hours=5))
    assert await of_mine() == ["schedule"]
    await beat(now + timedelta(hours=7))
    assert await of_mine() == ["schedule", "schedule"]


def own_business() -> dict[str, Any]:
    rows = [{"order": f"o{i}", "value": 100 + i, "late": "yes" if i % 2 else "no"} for i in range(60)]
    return {
        "name": "Own shop",
        "slug": "own_shop",
        "value_at_risk_column": "value",
        "target_column": "late",
        "class_descriptions": {"no": "on time", "yes": "late"},
        "safe_classes": ["no"],
        "natural_language_policy": "Orders that are late are a problem.",
        "rows": rows,
    }


@pytest.mark.parametrize("at", ["train_models", None])
async def test_a_restart_fails_the_run_that_was_at_work(api: Api, settings, gpu, at: str | None) -> None:
    queue = api.app.state.streams.subscribe(HOSPITAL)
    reply = await api.client.post(f"{BASE}/workflows/improve_models/run", json={})
    run_id = reply.json()["id"]
    if at:  # else the run is cut before its first step
        await watch_until(queue, at)
    await api.app.state.workflows.close()
    async with running(settings, gpu) as again:
        run = (await again.client.get(f"{V1}/workflow-runs/{run_id}")).json()
    assert run["status"] == "failed" and run["finished_at"], run
    [failed] = [s for s in run["steps"] if s["status"] == "failed"]
    assert failed["error"] == "The server restarted." and failed["name"] == (at or "collect_rows")
    assert {s["status"] for s in run["steps"]} <= {"done", "failed", "skipped"}


async def test_a_step_that_stored_an_id_is_picked_up_after_a_restart(
    api: Api, settings, gpu, monkeypatch: pytest.MonkeyPatch
) -> None:
    reached = asyncio.Event()
    picked_up: list[dict] = []

    async def rented(context: Context) -> dict[str, Any]:
        if stored := context.step.facts:
            picked_up.append(dict(stored))
            return stored | {"done": True}
        await context.save({"machine": "m-1"})
        reached.set()
        await asyncio.Event().wait()

    async def nothing(context: Context) -> dict[str, Any]:
        return {}

    steps = dict.fromkeys(
        ("gather_examples", "check_examples", "set_exam_aside", "write_examples", "score_before"), nothing
    )
    steps |= dict.fromkeys(("agree_cost", "pick_best", "sit_exam", "referee", "open_to_users"), nothing)
    steps |= {"train_on_gpu": rented, "report": nothing}
    fake = Kind(steps, "train_models", resumable=frozenset({"train_on_gpu"}))
    monkeypatch.setitem(REGISTRY, "train_own_ai", fake)
    reply = await api.client.post(f"{BASE}/workflows/train_own_ai/run", json={})
    run_id = reply.json()["id"]
    await reached.wait()
    await api.app.state.workflows.close()
    async with running(settings, gpu) as again:
        run = await finished(again, run_id)
    assert run["status"] == "done", run
    assert picked_up == [{"machine": "m-1"}]
    assert facts(run)["train_on_gpu"] == {"machine": "m-1", "done": True}


async def test_a_run_that_may_finish_alone_puts_only_better_models_live(api: Api) -> None:
    run = await start(api, "improve_models", finish_alone=True)
    assert run["status"] == "done", run["steps"]
    went = facts(run)["go_live"]
    assert [o["job"] for o in went["live"]] == ["problem"]
    assert went["kept"] == [{"job": "new_kind", "target": "ground_truth_label", "reason": "no_exam"}]
    assert facts(run)["final_exam"]["results"][0]["outcome"] == "better"
    assert facts(run)["trial_run"]["orders"] == 0


async def rewrite(api: Api, model_id: str, **changes: Any) -> None:
    """Changes a stored model, to reach a state the test machines cannot train."""
    async with api.app.state.sessions() as session:
        model = await session.get(TrainedModel, uuid.UUID(model_id))
        model.family = changes.pop("family", model.family)
        model.recipe = model.recipe | changes
        await session.commit()


async def test_a_live_reading_model_reads_its_data_version_and_a_broken_one_steps_down(
    api: Api, worker: Worker
) -> None:
    order = await next_order(api)  # before the run, so the version holds it
    run = await start(api, "improve_models", job="problem")
    await answer(api, run, go=False)

    # The stand-in wins no contest here, so the stored winner is renamed to one.
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    model_id = boards[0]["models"][0]["id"]
    await rewrite(api, model_id, family="stand_in", made_up=False)
    await put_live(api, "problem")
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"
    said = next(
        name
        for name in boards[0]["models"][0]["exam"]["found_by_problem"]
        if name != order.ground_truth_label and name != order.predicted_class
    )
    reply = await api.client.post(f"{V1}/decisions/{order.id}/feedback", json={"corrected_label": said})
    assert reply.status_code == 200 and reply.json()["applies"] == "now", reply.text
    # It reads the checking rows, so it is scored on the exam rows.
    assert reply.json()["validation_rows"] == 150 and reply.json()["f1_before"] < 1
    assert facts(await start(api, "health_round"))["check_score"]["score"] < 100

    # The version's rows, with the corrected order's old answer replaced.
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(model_id))
    bundle = worker.contexts[HOSPITAL].bundle
    assert len(bundle.anchors) == len(stored.recipe["kept"]) > 32
    mine = {name: value for name, value in order.masked_payload.items() if name in bundle.column_kinds}
    assert [a.label for a in bundle.anchors if mine.items() >= a.row_data.items() >= mine.items()] == [said]

    # The built-in model answers with the same engine, and is still another model.
    body = {"job": "problem", "target": boards[0]["target"], "model_id": None}
    await api.client.post(f"{BASE}/models/live", json=body)
    assert facts(await start(api, "health_round"))["check_score"]["last_score"] is None
    await put_live(api, "problem")

    await rewrite(api, model_id, family="logistic", classes=["gone"])
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    assert boards[0]["live_id"] is None


async def test_a_refit_that_answers_differently_is_written_once_the_model_is_live(api: Api) -> None:
    run = await start(api, "improve_models", job="problem")
    await answer(api, run, go=False)
    model = (await api.client.get(f"{BASE}/models")).json()["boards"][0]["models"][0]
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(model["id"]))
        stored.fingerprint = "another library's answers"
        await session.commit()
    live._fitted.clear()  # as after a restart

    async def lines() -> list[str]:
        found = (await api.client.get(f"{V1}/activity")).json()["items"]
        return [line["kind"] for line in found if line["kind"] in ("model_went_live", "model_refit_differs")]

    row = (await next_order(api)).masked_payload
    tried = await api.client.post(f"{V1}/models/{model['id']}/predict", json={"row": row})
    assert tried.status_code == 200 and await lines() == []

    await put_live(api, "problem")
    await next_order(api)
    await next_order(api)
    assert await lines() == ["model_refit_differs", "model_went_live"]
    told = (await api.client.get(f"{V1}/notifications")).json()["items"]
    assert "model_refit_differs" not in [line["kind"] for line in told]


async def test_the_amount_and_a_picked_column_are_learned_and_answer(api: Api) -> None:
    base = f"{V1}/workspaces/supply_chain_tariff"

    async def made(job: str, target: str) -> dict[str, Any]:
        run = await start(api, "improve_models", base, job=job, target=target)
        if run["status"] == "needs_you":
            run = await answer(api, run, go=False)
        assert run["status"] in ("done", "stopped"), run["steps"]
        boards = (await api.client.get(f"{base}/models")).json()["boards"]
        [board] = [b for b in boards if (b["job"], b["target"]) == (job, target)]
        return board["models"][0]

    detail = (await api.client.get(base)).json()
    amount = await made("amount", detail["policy"]["regression_column"])
    body = {"job": "amount", "target": amount["target"], "model_id": amount["id"]}
    assert (await api.client.post(f"{base}/models/live", json=body)).status_code == 200
    created = await api.app.state.streams.step("supply_chain_tariff")
    said = created.quantile_forecast
    assert said["p10"] <= said["p50"] <= said["p90"]

    columns = (await api.client.get(f"{base}/models")).json()["learnable_columns"]
    column = await made("column", columns[0])
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(column["id"]))
    assert stored.results["exam"] and stored.results["verdict"] is None
    last = (await api.client.get(f"{base}/workflow-runs")).json()[0]
    assert facts(last)["final_exam"]["results"][0]["outcome"] == "nothing_live"
    reply = await api.client.post(f"{V1}/models/{column['id']}/predict", json={"row": created.masked_payload})
    assert reply.status_code == 200, reply.text

    # One set of rows for the reading model: a column model leaves it alone, another version does not.
    problem = await made("problem", detail["policy"]["target_column"])
    for model in (amount, problem, column):
        await rewrite(api, model["id"], family="stand_in", made_up=False)

    async def live_after(model: dict[str, Any]) -> dict[str, str]:
        body = {"job": model["job"], "target": model["target"], "model_id": model["id"]}
        reply = await api.client.post(f"{base}/models/live", json=body)
        assert reply.status_code == 200, reply.text
        return {b["job"]: b["live_id"] for b in reply.json()["boards"] if b["live_id"]}

    assert await live_after(problem) == {"problem": problem["id"]}
    assert await live_after(column) == {"problem": problem["id"], "column": column["id"]}
    assert await live_after(amount) == {"amount": amount["id"], "column": column["id"]}
    lines = (await api.client.get(f"{V1}/activity", params={"kind": "model_went_live"})).json()["items"]
    down = [
        (line["details"]["job"], line["details"]["stepped_down"])
        for line in reversed(lines)
        if "stepped_down" in line["details"]
    ]
    # "How much" gave way to "which problem", then the other way round; the column model moved neither.
    assert down == [("amount", amount["number"]), ("problem", problem["number"])]


async def test_a_score_that_fell_starts_the_models_being_kept_fresh(api: Api) -> None:
    first = await start(api, "health_round")
    async with api.app.state.sessions() as session:
        row = await session.get(WorkflowRun, uuid.UUID(first["id"]))
        row.steps = [
            step | {"facts": step["facts"] | {"score": 200.0}} if step["name"] == "check_score" else step
            for step in row.steps
        ]
        await session.commit()
    run = await start(api, "health_round")
    assert facts(run)["check_score"]["change"] < -5
    # The follow-up starts from inside the finished run's task.
    await asyncio.gather(*api.app.state.workflows.tasks.values())
    listed = (await api.client.get(f"{BASE}/workflow-runs")).json()
    assert (listed[0]["kind"], listed[0]["trigger"]) == ("improve_models", "workflow")
    restored = await api.client.post(f"{BASE}/restore")
    assert restored.status_code == 200
    listed = (await api.client.get(f"{BASE}/workflow-runs")).json()
    assert listed[0]["status"] == "stopped" and listed[0]["finished_at"]
    assert {s["status"] for s in listed[0]["steps"]} == {"done", "skipped"}


async def test_a_blend_is_left_out_while_another_engine_answers_for_a_member(api: Api) -> None:
    run = await start(api, "improve_models", job="problem")
    await answer(api, run, go=False)
    model = await put_live(api, "problem")
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(model["id"]))
        # The test worker is the stand-in, so a member stored as NVIDIA's is no longer the one answering.
        stored.family = "blend"
        stored.recipe = stored.recipe | {"family": "blend", "members": ["logistic", "nvidia_tabular"]}
        await session.commit()
    order = await next_order(api)
    assert order.engine_used == "cpu-dev-fallback"
    reply = await api.client.post(
        f"{V1}/decisions/{order.id}/feedback", json={"corrected_label": order.predicted_class}
    )
    assert reply.json()["applies"] == "now", reply.text
    assert (await api.client.get(f"{BASE}/models")).json()["boards"][0]["live_id"] == model["id"]


async def test_a_run_stopped_while_it_trains_stores_nothing(api: Api) -> None:
    queue = api.app.state.streams.subscribe(HOSPITAL)
    run_id = (await api.client.post(f"{BASE}/workflows/improve_models/run", json={})).json()["id"]
    training = False
    while not training:
        _, data = await queue.get()
        training = any(
            s["name"] == "train_models" and s["status"] == "running" for s in data.get("steps", [])
        )
    early = await api.client.post(f"{V1}/workflow-runs/{run_id}/answer", json={"go": True})
    assert early.status_code == 409
    run = await answer(api, {"id": run_id}, go=False)
    assert run["status"] == "stopped", run
    assert {s["status"] for s in run["steps"]} == {"done", "skipped"}
    assert (await api.client.get(f"{BASE}/data")).json()["versions"] == []
    again = await api.client.post(f"{BASE}/workflows/improve_models/run", json={})
    assert again.status_code == 202, again.text


async def test_what_was_started_stays_counted_through_a_no_a_stop_and_an_error(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    for _ in range(40):
        await next_order(api)
    engine = api.app.state.workflows
    send = engine.sender.send

    async def after_first_fix(then: Any) -> dict[str, Any]:
        """A run of clear_queue in which `then` happens while the first fix is being sent."""
        run = await start(api, "clear_queue")
        assert len(facts(run)["plan_fixes"]["chosen"]) > 1

        async def interrupted(deliveries: Any) -> None:
            monkeypatch.setattr(engine.sender, "send", send)
            await send(deliveries)
            await then(run)

        monkeypatch.setattr(engine.sender, "send", interrupted)
        return await answer(api, run, go=True)

    async def press_stop(run: dict[str, Any]) -> None:
        await api.client.put(f"{BASE}/stop", json={"is_stopped": True})

    async def say_no(run: dict[str, Any]) -> None:
        await api.client.post(f"{V1}/workflow-runs/{run['id']}/answer", json={"go": False})

    async def fail(run: dict[str, Any]) -> None:
        raise OSError("the app is gone")

    for then, status in ((say_no, "stopped"), (fail, "failed")):
        before = await approved_orders(api)
        run = await after_first_fix(then)
        assert run["status"] == status, run
        assert facts(run)["start_fixes"]["started"] == await approved_orders(api) - before == 1

    before = await approved_orders(api)
    run = await after_first_fix(press_stop)
    assert run["status"] == "needs_you", run
    assert facts(run)["start_fixes"]["started"] == 1
    await api.client.put(f"{BASE}/stop", json={"is_stopped": False})
    run = await answer(api, run, go=True)
    assert run["status"] == "done", run
    done = facts(run)["start_fixes"]
    assert done["started"] == await approved_orders(api) - before == len(facts(run)["plan_fixes"]["chosen"])
    assert done["skipped"] == 0


async def test_by_itself_a_run_starts_nothing_above_the_ceiling(api: Api) -> None:
    for _ in range(12):
        await next_order(api)
    api.app.state.workflows.ceiling_usd = -1
    run = await start(api, "clear_queue", finish_alone=True)
    chosen = facts(run)["plan_fixes"]["chosen"]
    assert run["status"] == "done" and chosen, run
    assert facts(run)["start_fixes"] == {"started": 0, "skipped": len(chosen), "cost_usd": 0, "worth_usd": 0}
    assert await approved_orders(api) == 0


async def test_no_model_goes_live_while_stopped(api: Api) -> None:
    await api.client.put(f"{BASE}/stop", json={"is_stopped": True})
    run = await start(api, "improve_models", job="problem", finish_alone=True)
    assert run["status"] == "needs_you", run
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    assert all(board["live_id"] is None for board in boards)


async def test_one_training_at_a_time_in_the_process(api: Api) -> None:
    other = "supply_chain_tariff"
    queue = api.app.state.streams.subscribe(HOSPITAL)
    api.app.state.streams.stream(other).subscribers.add(queue)  # one queue keeps the order of both
    runs = [f"{V1}/workspaces/{slug}/workflows/improve_models/run" for slug in (HOSPITAL, other)]
    made = await asyncio.gather(*(api.client.post(path, json={"job": "problem"}) for path in runs))
    for reply in made:
        await finished(api, reply.json()["id"])

    trained: list[str] = []  # who showed work in training, then who ended it, in the order seen
    while not queue.empty():
        event, data = queue.get_nowait()
        if event != "workflow_step":
            continue
        [step] = [s for s in data["steps"] if s["name"] == "train_models"]
        if step["status"] == "done" or step["facts"].get("done", 0) > 0:
            trained.append(data["workspace_slug"])
    first_to_last = list(dict.fromkeys(trained))
    assert len(first_to_last) == 2
    assert trained == sorted(trained, key=first_to_last.index)  # never one, the other, the first again


async def test_a_no_that_lands_while_the_run_is_saved_stays(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    armed: list[str] = []
    get = AsyncSession.get

    async def nothing(context: Context) -> dict[str, Any]:
        return {}

    async def last_step(context: Context) -> dict[str, Any]:
        # Two saves follow: the step's own, then the one that ends the run as done.
        armed.extend([str(context.run_id)] * 2)
        return {}

    async def get_then_no(session: AsyncSession, table: type, *args: Any, **kwargs: Any) -> Any:
        row = await get(session, table, *args, **kwargs)
        if table is WorkflowRun and armed:
            run_id = armed.pop()
            if armed:
                return row
            # The engine has just read the run as running; the person's "no" commits before its write.
            path = f"{V1}/workflow-runs/{run_id}/answer"
            assert (await api.client.post(path, json={"go": False})).status_code == 200
        return row

    steps = dict.fromkeys(("check_parts", "check_score", "test_recovery"), nothing) | {"report": last_step}
    monkeypatch.setitem(REGISTRY, "health_round", Kind(steps, "train_models"))
    monkeypatch.setattr(AsyncSession, "get", get_then_no)
    run = await start(api, "health_round")
    assert not armed and run["status"] == "stopped", run


async def test_a_run_that_could_not_be_saved_fails_and_frees_the_business(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    engine = api.app.state.workflows
    save = engine.save
    calls = 0

    async def broken_once(*args: Any, **kwargs: Any) -> None:
        nonlocal calls
        calls += 1
        if calls == 5:
            raise OperationalError("update", {}, Exception("lost connection"))
        await save(*args, **kwargs)

    monkeypatch.setattr(engine, "save", broken_once)
    run = await start(api, "health_round")
    assert run["status"] == "failed" and run["finished_at"], run
    [failed] = [s for s in run["steps"] if s["status"] == "failed"]
    assert failed["error"] == "The run could not be saved."
    assert (await start(api, "health_round"))["status"] == "done"


async def test_a_run_of_an_own_ai_is_its_owners(api: Api) -> None:
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == HOSPITAL))
        own = OwnAi(
            workspace_id=workspace.id,
            owner_guest_hash="another browser",
            slug="theirs",
            name="Theirs",
            kind="sort",
            goal="sort",
        )
        session.add(own)
        await session.flush()
        run = WorkflowRun(
            workspace_id=workspace.id,
            own_ai_id=own.id,
            kind="train_own_ai",
            trigger="button",
            actor_kind="guest",
            status="needs_you",
            settings={},
            steps=[{"name": "agree_cost", "status": "needs_you", "facts": {"cost_usd": 4.2}}],
            trace_id=uuid.uuid4().hex,
        )
        session.add(run)
        await session.commit()
    path = f"{V1}/workflow-runs/{run.id}"
    assert (await api.client.get(path)).status_code == 404
    assert (await api.client.post(f"{path}/answer", json={"go": False})).status_code == 404
    queue = api.app.state.streams.subscribe(HOSPITAL)
    assert (await api.client.post(f"{BASE}/restore")).status_code == 200
    assert "workflow_step" not in [queue.get_nowait()[0] for _ in range(queue.qsize())]
    async with api.app.state.sessions() as session:
        assert (await session.get(WorkflowRun, run.id)).status == "needs_you"


async def test_a_corrected_order_keeps_its_known_amount(api: Api) -> None:
    slug = "supply_chain_tariff"
    created = await api.app.state.streams.step(slug)

    async def pool_amounts() -> dict[str, float | None]:
        async with api.app.state.sessions() as session:
            workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
            pool = await collect(session, workspace, await active_policy(session, workspace))
        return {row.origin: row.amount for row in reversed(pool.rows)}

    known = (await pool_amounts())["known_outcome"]
    reply = await api.client.post(
        f"{V1}/decisions/{created.id}/feedback", json={"corrected_label": created.predicted_class}
    )
    assert reply.status_code == 200, reply.text
    assert known is not None and (await pool_amounts())["correction"] == known
