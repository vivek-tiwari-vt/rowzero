"""Whole runs through the app: the models kept fresh, the waiting list, the health round, and the starts."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select

from app.models.entities import StreamDecision, TrainedModel, WorkflowRun
from app.services.gpu_client import GpuClient
from app.services.workflows import REGISTRY, Context, Kind
from tests.conftest import Api, running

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


def facts(run: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {step["name"]: step["facts"] for step in run["steps"]}


async def next_order(api: Api) -> StreamDecision:
    created = await api.app.state.streams.step(HOSPITAL)
    async with api.app.state.sessions() as session:
        return await session.get(StreamDecision, created.id)


async def test_the_models_are_kept_fresh_from_end_to_end(api: Api) -> None:
    for _ in range(5):
        await next_order(api)
    queue = api.app.state.streams.subscribe(HOSPITAL)
    run = await start(api, "improve_models")
    assert run["status"] == "needs_you", run
    found = facts(run)
    assert found["collect_rows"]["exam"] == 150
    assert found["make_rows"]["used"] in (True, False)
    assert found["train_models"]["done"] == found["train_models"]["total"] > 0
    assert "nvidia_tabular" not in found["train_models"]["families"]
    assert found["trial_run"]["orders"] == 5
    offered = {(o["job"], o["target"]) for o in found["go_live"]["live"]}
    assert offered and len(offered) + len(found["go_live"]["kept"]) == len(found["compare_models"]["picked"])

    # Every step was seen starting and ending, in order.
    events = []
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
    assert lines and not any("refit_differs" in line["details"] for line in lines)

    row = order.masked_payload
    said = await api.client.post(f"{V1}/models/{model['id']}/predict", json={"row": row})
    assert said.status_code == 200, said.text
    assert said.json()["answer"] == order.predicted_class

    data = (await api.client.get(f"{BASE}/data")).json()
    [version] = data["versions"]
    assert (
        version["kept"] == found["clean_rows"]["kept"] and data["new_since_last"] == 1
    )  # the order checked since
    table = await api.client.get(f"{V1}/data-versions/{version['id']}.csv")
    assert table.status_code == 200 and len(table.text.splitlines()) > version["kept"]

    back = await api.client.post(
        f"{BASE}/models/live", json={"job": "problem", "target": problem["target"], "model_id": None}
    )
    assert back.status_code == 200 and back.json()["boards"][0]["live_id"] is None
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
    assert reply.json()["f1_before"] == reply.json()["f1_after"]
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
    assert (await runs())[-1] == ("clear_queue", "orders")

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


async def test_a_restart_fails_the_run_that_was_at_work(api: Api, settings, gpu) -> None:
    reply = await api.client.post(f"{BASE}/workflows/improve_models/run", json={})
    run_id = reply.json()["id"]
    await api.app.state.workflows.close()
    async with running(settings, gpu) as again:
        run = (await again.client.get(f"{V1}/workflow-runs/{run_id}")).json()
    assert run["status"] == "failed", run
    assert [s["error"] for s in run["steps"] if s["status"] == "failed"] in ([], ["The server restarted."])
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


async def test_a_live_reading_model_reads_its_data_version_and_a_broken_one_steps_down(api: Api) -> None:
    run = await start(api, "improve_models", job="problem")
    await answer(api, run, go=False)
    order = await next_order(api)

    async def rewrite(model_id: str, **changes: Any) -> None:
        async with api.app.state.sessions() as session:
            model = await session.get(TrainedModel, uuid.UUID(model_id))
            model.family = changes.pop("family", model.family)
            model.recipe = model.recipe | changes
            await session.commit()

    # The stand-in wins no contest here, so the stored winner is renamed to one.
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    model_id = boards[0]["models"][0]["id"]
    await rewrite(model_id, family="stand_in", made_up=True)
    await put_live(api, "problem")
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"
    reply = await api.client.post(
        f"{V1}/decisions/{order.id}/feedback", json={"corrected_label": order.predicted_class}
    )
    assert reply.status_code == 200 and reply.json()["applies"] == "now", reply.text

    await rewrite(model_id, family="logistic", classes=["gone"])
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"
    boards = (await api.client.get(f"{BASE}/models")).json()["boards"]
    assert boards[0]["live_id"] is None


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
    reply = await api.client.post(f"{V1}/models/{column['id']}/predict", json={"row": created.masked_payload})
    assert reply.status_code == 200, reply.text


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
    assert listed[0]["status"] == "stopped"


async def test_a_blend_steps_down_when_another_engine_answers_for_a_member(api: Api) -> None:
    run = await start(api, "improve_models", job="problem")
    await answer(api, run, go=False)
    model = await put_live(api, "problem")
    async with api.app.state.sessions() as session:
        stored = await session.get(TrainedModel, uuid.UUID(model["id"]))
        # The test worker is the stand-in, so a member stored as NVIDIA's is no longer the one answering.
        stored.family = "blend"
        stored.recipe = stored.recipe | {"family": "blend", "members": ["logistic", "nvidia_tabular"]}
        await session.commit()
    assert (await next_order(api)).engine_used == "cpu-dev-fallback"
    assert (await api.client.get(f"{BASE}/models")).json()["boards"][0]["live_id"] is None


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
