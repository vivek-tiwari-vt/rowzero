""" "Train your own AI" when something fails, or somebody tries what they should not: money and paid work."""

import asyncio
import hashlib
import json
import random
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from botocore.exceptions import EndpointConnectionError
from sqlalchemy import select
from test_access import add_business, browser, member
from test_own_live import (
    ANSWER,
    BASE,
    DEMO,
    ROWS,
    TOPICS,
    V1,
    World,
    admin_who_may_rent,
    app,
    banking,
    hub,
    job_writes,
    machines,
    make,
    served,
    steps,
    train,
    until,
    world,
)

from app.models.entities import OwnAi, OwnModel, WorkflowRun
from app.services.gpu_client import GpuClient
from app.services.own_ai.live import RESTARTED, recover_openings
from app.services.own_ai.ready_made import PROJECTS
from app.services.seeder import load_templates
from conftest import DATASETS_DIR, Api, ScriptedTokenFactory, running

__all__ = ["app", "world"]
PASSWORD = {"password": "a-long-enough-password"}


async def job_at_work(world: World, client: httpx.AsyncClient, own: str, *ways: str):
    run = (await train(client, own, ways=list(ways or ["trained"]), base=BASE))["id"]
    job = (await machines(world, len(world.cloud.machines) + 1))[-1]
    job.state = "running"
    return run, job


async def trained_and_open(world: World, client: httpx.AsyncClient, own: str, *ways: str):
    before = len(world.cloud.machines)
    run = (await train(client, own, ways=list(ways or ["trained"]), base=BASE))["id"]
    job = (await machines(world, before + 1))[before]
    job.state = "running"
    job_writes(world, job.spec.run)
    assert (await until(client, run, "needs_you", "failed", "done"))["status"] == "needs_you"
    job.state = "done"
    await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": True})
    endpoint = (await machines(world, before + 2))[before + 1]
    endpoint.state = "running"
    found = await until(client, run, "failed", "done")
    assert steps(found)["open_to_users"]["status"] == "done", found
    return run, endpoint


async def both_ways(world: World, client: httpx.AsyncClient, own: str) -> tuple[str, dict[str, str]]:
    """A trained model open at its endpoint and a tested `simple` one beside it; its address and model ids."""
    await trained_and_open(world, client, own)
    run = (await train(client, own, ways=["simple"]))["id"]
    await until(client, run, "needs_you", "failed")
    found = await seen(client, own)
    return found["slug"], {m["way"]: m["id"] for m in found["models"]}


async def seen(client: httpx.AsyncClient, own: str) -> dict[str, Any]:
    return (await client.get(f"{V1}/own-ai/{own}")).json()


async def asked(api: Api, slug: str, key: str | None = None) -> int:
    headers = {"authorization": f"Bearer {key}"} if key else {}
    question = {"question": ROWS[0]["question"]}
    return (await browser(api, **headers).post(f"{V1}/own-ai/{slug}/ask", json=question)).status_code


async def test_a_strangers_stop_switch_in_a_public_demo_leaves_the_job_running(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    run, job = await job_at_work(world, client, own)
    stop = await browser(app).put(f"{V1}/workspaces/{DEMO}/stop", json={"is_stopped": True})
    assert stop.status_code == 200
    job_writes(world, job.spec.run)
    found = await until(client, run, "needs_you", "failed")
    assert steps(found)["train_on_gpu"]["status"] == "done", found
    assert "reason" not in steps(found)["open_to_users"]["facts"]


async def test_one_failed_read_of_the_bucket_is_tried_again(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    paginator, failures = world.s3.get_paginator, []

    def once(name: str):
        if not failures:
            failures.append(1)
            raise EndpointConnectionError(endpoint_url="https://storage")
        return paginator(name)

    world.s3.get_paginator = once
    run, job = await job_at_work(world, client, own)
    async with asyncio.timeout(20):
        # The read happens on another thread, so it is watched for.
        while not failures:  # noqa: ASYNC110
            await asyncio.sleep(0.02)
    job_writes(world, job.spec.run)
    found = await until(client, run, "needs_you", "failed")
    assert failures and steps(found)["train_on_gpu"]["status"] == "done", found


async def test_a_result_that_cannot_be_read_stops_the_job_before_the_run_ends(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    run, job = await job_at_work(world, client, own)
    world.s3.files[f"runs/{job.spec.run}/out/done.json"] = b"{}"  # no answers beside it
    found = await until(client, run, "needs_you", "failed", "done")
    assert found["status"] == "failed" and not job.holds_a_machine(), found
    assert (await seen(client, own))["models"][0]["status"] == "failed"


async def test_files_that_cannot_be_stored_leave_the_other_ways(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)

    def refuse(**_: Any) -> None:
        raise EndpointConnectionError(endpoint_url="https://storage")

    world.s3.put_object = refuse
    run = (await train(client, own, ways=["simple", "trained"], base=BASE))["id"]
    found = await until(client, run, "needs_you", "failed", "done")
    assert steps(found)["train_on_gpu"]["status"] == "skipped" and not world.cloud.machines, found
    assert {m["way"]: m["status"] for m in (await seen(client, own))["models"]} == {
        "simple": "tested",
        "trained": "failed",
    }


async def test_a_restart_after_training_still_tests_the_paid_model(world: World, gpu: GpuClient) -> None:
    async with running(world.settings, gpu, **world.stands_in()) as first:
        first.app.state.own.poll_s = 0.02
        client = await admin_who_may_rent(first)
        own = await make(client)
        run, job = await job_at_work(world, client, own, "simple", "trained")
        await first.app.state.own.heavy.acquire()  # another visitor's check is at work
        job_writes(world, job.spec.run)
        async with asyncio.timeout(20):
            while True:
                found = (await client.get(f"{V1}/workflow-runs/{run}")).json()
                if steps(found)["pick_best"]["status"] == "running":
                    break
                await asyncio.sleep(0.02)
        job.state = "done"
        cookies = dict(client.cookies)
    async with running(world.settings, gpu, **world.stands_in()) as api:
        client = browser(api)
        client.cookies.update(cookies)
        found = await until(client, run, "needs_you", "failed", "done")
        assert found["status"] == "needs_you", found
        assert {s["way"] for s in steps(found)["sit_exam"]["facts"]["scores"]} == {"simple", "trained"}
        assert len((await seen(client, own))["models"]) == 2 and len(world.cloud.machines) == 1


async def test_a_refused_go_live_keeps_the_old_key_and_says_why(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    slug, by_way = await both_ways(world, client, own)
    live = f"{V1}/own-ai/{own}/live"
    key = (await client.post(live, json={"model_id": by_way["simple"]})).json()["access_key"]
    app.app.state.own.rentals.limit_usd = 0
    refused = await client.post(live, json={"model_id": by_way["trained"]})
    assert refused.json()["detail"] == "The owner has not set a GPU spending limit.", refused.text
    assert await asked(app, slug, key) == 200


async def test_leaving_a_trained_model_does_not_wait_for_nebius_to_delete_its_endpoint(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    slug, by_way = await both_ways(world, client, own)

    async def slow(_: str) -> None:
        world.cloud.stops_asked += 1

    world.cloud.stop_endpoint = slow
    switched = await client.post(f"{V1}/own-ai/{own}/live", json={"model_id": by_way["simple"]})
    assert switched.status_code == 200, switched.text
    assert await asked(app, slug, switched.json()["access_key"]) == 200


async def test_a_new_version_opens_from_its_run_and_a_no_leaves_the_open_one_awake(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    first_run, first = await trained_and_open(world, client, own)

    delete, calls = world.cloud.stop_endpoint, []

    async def slow(remote_id: str) -> None:
        calls.append(remote_id)  # Nebius goes on deleting after it took the first request
        if len(calls) > 1:
            await delete(remote_id)

    world.cloud.stop_endpoint = slow
    _, second = await trained_and_open(world, client, own)
    assert not first.holds_a_machine() and second.holds_a_machine()

    run = (await train(client, own, ways=["simple"]))["id"]
    await until(client, run, "needs_you", "failed")
    assert (await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": False})).status_code == 200
    late = await client.post(f"{V1}/workflow-runs/{first_run}/answer", json={"go": False})
    assert late.status_code == 409
    assert second.holds_a_machine() and (await seen(client, own))["awake"] == "awake"


async def test_an_endpoint_that_answers_differently_stays_closed_and_says_why(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    run, job = await job_at_work(world, client, own)
    job_writes(world, job.spec.run)
    await until(client, run, "needs_you")
    job.state = "done"

    async def slow(_: str) -> None:
        world.cloud.stops_asked += 1

    world.cloud.stop_endpoint = slow
    wrong = {"role": "assistant", "content": "nonsense"}
    reply = {"id": "c", "object": "chat.completion", "created": 0, "model": "own"}
    reply["choices"] = [{"index": 0, "finish_reason": "stop", "message": wrong}]
    app.app.state.own.endpoint_http = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=reply))
    )
    await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": True})
    (await machines(world, 2))[1].state = "running"
    found = await until(client, run, "failed", "done")
    assert "answered 0 of 20" in steps(found)["open_to_users"]["error"], found
    assert world.cloud.stops_asked >= 1 and (await seen(client, own))["live_id"] is None


async def test_the_exam_cannot_be_changed_during_a_run_and_removal_empties_the_bucket(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    slug = await add_business(client, load_templates(DATASETS_DIR), "corner_shop")
    for removal in (f"/workspaces/{slug}", "/me"):
        own = await make(client, slug if removal != "/me" else DEMO)
        run, job = await job_at_work(world, client, own)
        rows = (await client.get(f"{V1}/own-ai/{own}/examples", params={"limit": 200})).json()["rows"]
        row = next(r for r in rows if r["part"] == "exam")
        path = f"{V1}/own-examples/{row['id']}"
        assert (await client.patch(path, json={"answer": TOPICS[0]})).status_code == 409
        assert (await client.delete(path)).status_code == 409
        job_writes(world, job.spec.run)
        await until(client, run, "needs_you")
        job.state = "done"
        assert world.s3.files
        body = PASSWORD if removal == "/me" else None
        gone = await client.request("DELETE", f"{V1}{removal}", json=body)
        assert gone.status_code in (200, 204), gone.text
        assert not world.s3.files, removal


async def test_a_visitor_leaves_nothing_on_a_shared_demo(settings, gpu: GpuClient) -> None:
    served_by = httpx.AsyncClient(transport=httpx.MockTransport(banking))
    async with running(settings, gpu, hub_http=served_by) as api:
        await asyncio.gather(*api.app.state.own.tasks)
        first, second = browser(api), browser(api)
        slug = PROJECTS[0]["slug"]
        own = (await second.get(f"{V1}/workspaces/{DEMO}/own-ai")).json()[0]["id"]
        total = (await second.get(f"{V1}/own-ai/{own}/examples")).json()["total"]
        down = {"is_good": False, "question": "RUDE WORDS", "answer": "MORE"}
        assert (await first.post(f"{V1}/own-ai/{slug}/thumbs", json=down)).status_code == 204
        assert (await second.get(f"{V1}/own-ai/{own}/examples")).json()["total"] == total
        assert (await second.get(f"{V1}/own-ai/{own}")).json()["thumbs_down"] == 1

        # Stopping a visitor's private run writes no line into the demo's record.
        mine = await make(first)
        run = (await train(first, mine, ways=["simple"]))["id"]
        await until(first, run, "needs_you")
        await first.post(f"{V1}/workflow-runs/{run}/answer", json={"go": False})
        record = (await second.get(f"{V1}/activity", params={"workspace": DEMO})).json()["items"]
        assert not [line for line in record if line["kind"].startswith("workflow")], record

        # The 61st question of an hour is refused.
        statuses = [await asked(api, slug) for _ in range(61)]
        assert statuses[-1] == 429 and statuses[0] == 200


def licensed(licence: str):
    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/api/models/"):
            facts = hub(request).json() | {"cardData": {"license": licence}}
            return httpx.Response(200, json=facts)
        return httpx.Response(503)

    return httpx.AsyncClient(transport=httpx.MockTransport(answer))


async def test_the_cost_and_the_licence_are_confirmed_before_a_machine_is_rented(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    start = f"{V1}/own-ai/{own}/train"
    wrong = await client.post(start, json={"ways": ["trained"], "base": BASE, "approved_limit_usd": 0.01})
    assert wrong.status_code == 409 and wrong.json()["estimate"]["limit_usd"] > 0, wrong.text

    app.app.state.own._hubs.clear()
    app.app.state.own.hub_http = licensed("llama3.1")
    estimate = await client.post(f"{V1}/own-ai/{own}/estimate", json={"ways": ["trained"], "base": BASE})
    body = {"ways": ["trained"], "base": BASE, "approved_limit_usd": estimate.json()["limit_usd"]}
    unread = await client.post(start, json=body)
    assert unread.status_code == 422 and "licence" in unread.json()["detail"], unread.text
    assert not world.cloud.machines


async def test_a_non_commercial_model_is_never_opened_and_an_approver_opens_nothing(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    slug = await add_business(client, load_templates(DATASETS_DIR), "corner_shop")
    own = await make(client, slug)
    app.app.state.own._hubs.clear()
    app.app.state.own.hub_http = licensed("cc-by-nc-4.0")
    estimate = await client.post(f"{V1}/own-ai/{own}/estimate", json={"ways": ["trained"], "base": BASE})
    body = {"ways": ["trained"], "base": BASE, "read_licence": True}
    body["approved_limit_usd"] = estimate.json()["limit_usd"]
    run = (await client.post(f"{V1}/own-ai/{own}/train", json=body)).json()["id"]
    job = (await machines(world))[0]
    job.state = "running"
    job_writes(world, job.spec.run)
    found = await until(client, run, "needs_you", "failed", "done")
    assert "not for business" in steps(found)["open_to_users"]["error"], found
    model = (await seen(client, own))["models"][0]["id"]
    refused = await client.post(f"{V1}/own-ai/{own}/live", json={"model_id": model})
    assert refused.status_code == 422 and "not for business" in refused.json()["detail"]

    approver = await member(app, client, "approver")
    assert (await approver.post(f"{V1}/own-ai/{own}/live", json={"model_id": model})).status_code == 403


def token_factory(fail=lambda system, user: False) -> ScriptedTokenFactory:
    """Sorts and writes well; a call that `fail` names does not get through."""
    factory = ScriptedTokenFactory()

    def reply(body: dict) -> dict:
        system, user = body["messages"][0]["content"], body["messages"][1]["content"]
        if fail(system, user):
            raise httpx.ConnectError("blip")
        if system.startswith("Two answers"):
            question = user.split("Question: ")[1].split("\n")[0]
            first, second = user.split("A: ")[1].split("\n\nB: ")
            worth = {f"Good {question}": 2, "": 0}
            a, b = worth.get(first, 1), worth.get(second, 1)
            return {"content": "N" if a == b else "A" if a > b else "B"}
        if "yes or no" in system:
            return {"content": "no"}
        if "Sort" in system:
            return {"content": ANSWER.get(user, "x")}
        return {"content": "same words"}

    factory.replies = [reply] * 5000
    return factory


@pytest.mark.parametrize("kind", ["sort", "write"])
async def test_a_failed_call_before_training_makes_up_no_gain(settings, gpu: GpuClient, kind: str) -> None:
    failed = []

    def fail(system: str, user: str) -> bool:
        # One plain question fails, and so does the client's own second try.
        if "Examples:" not in system and "Two answers" not in system and "yes or no" not in system:
            if len(failed) < 2 and (not failed or failed[0] == user):
                failed.append(user)
                return True
        return False

    async with running(settings, gpu, token_factory(fail).llm()) as api:
        client = browser(api)
        if kind == "sort":
            own = await make(client)
        else:
            body = {"name": "Our tone", "kind": "write", "goal": "Answer customers in our tone."}
            own = (await client.post(f"{V1}/workspaces/{DEMO}/own-ai", json=body)).json()["id"]
            rows = [{"question": r["question"], "answer": f"Good {r['question']}"} for r in ROWS[:50]]
            await client.post(f"{V1}/own-ai/{own}/examples", json={"rows": rows})
        run = (await train(client, own, ways=["instructions"], rounds=1))["id"]
        found = await until(client, run, "needs_you", "failed", "done")
        assert steps(found)["score_before"]["status"] == "skipped", found
        score = steps(found)["sit_exam"]["facts"]["scores"][0]
        assert score["before"] is None and score["outcome"] == "same", score


async def test_a_judge_that_does_not_answer_holds_the_paid_model_until_asked_again(
    world: World, gpu: GpuClient
) -> None:
    down = [True]
    factory = token_factory(lambda system, user: bool(down) and system.startswith("Two answers"))
    async with running(world.settings, gpu, factory.llm(), **world.stands_in()) as api:
        api.app.state.own.poll_s = 0.02
        client = await admin_who_may_rent(api)
        body = {"name": "Our tone", "kind": "write", "goal": "Answer customers in our tone."}
        own = (await client.post(f"{V1}/workspaces/{DEMO}/own-ai", json=body)).json()["id"]
        rows = [{"question": r["question"], "answer": f"Good {r['question']}"} for r in ROWS[:50]]
        await client.post(f"{V1}/own-ai/{own}/examples", json={"rows": rows})
        run, job = await job_at_work(world, client, own)
        prefix = f"runs/{job.spec.run}"
        lines = world.s3.files[f"{prefix}/in/questions.jsonl"].decode().splitlines()
        for name, said in (("before", "bad"), ("after", "Good {}")):
            world.s3.files[f"{prefix}/out/answers_{name}.jsonl"] = "".join(
                json.dumps({"id": r["id"], "answer": said.format(r["question"])}) + "\n"
                for r in map(json.loads, lines)
            ).encode()
        world.s3.files[f"{prefix}/out/done.json"] = b"{}"
        found = await until(client, run, "needs_you", "failed", "done")
        assert steps(found)["sit_exam"]["status"] == "needs_you", found
        assert steps(found)["sit_exam"]["facts"]["reason"]
        down.clear()
        await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": True})
        found = await until(client, run, "needs_you", "failed", "done")
        assert steps(found)["sit_exam"]["status"] == "done", found
        assert len(world.cloud.machines) == 1
        spent = (await seen(client, own))["models"][0]["spent_usd"]
        assert spent > 0, "the judging is counted with the model"


async def test_the_exam_does_not_choose_the_way(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    rng = random.Random(1)
    # Most answers are given at random, which counting words cannot learn, whichever rows end up in the tune set.
    rows = [r | {"answer": rng.choice(TOPICS)} if rng.random() < 0.7 else r for r in ROWS]
    truth = {r["question"]: r["answer"] for r in rows}
    own = await make(client, rows=rows)
    run, job = await job_at_work(world, client, own, "simple", "trained")
    prefix = f"runs/{job.spec.run}"
    tune = {json.loads(n)["id"] for n in world.s3.files[f"{prefix}/in/tune.jsonl"].decode().splitlines()}
    job_writes(world, job.spec.run)
    name = f"{prefix}/out/answers_after.jsonl"
    # Right on every tune question and on almost no exam question.
    said = [
        {"id": r["id"], "answer": truth[r["question"]] if r["id"] in tune else TOPICS[0]}
        for r in map(json.loads, world.s3.files[f"{prefix}/in/questions.jsonl"].decode().splitlines())
    ]
    world.s3.files[name] = "".join(json.dumps(r) + "\n" for r in said).encode()
    found = await until(client, run, "needs_you", "failed", "done")
    assert steps(found)["pick_best"]["facts"]["picked"] == "trained", found
    offered = steps(found)["open_to_users"]["facts"]["model_id"]
    async with app.app.state.sessions() as session:
        assert (
            await session.scalar(select(OwnModel.way).where(OwnModel.id == uuid.UUID(offered)))
        ) == "trained"


def dataset_with_no_licence(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/splits":
        return httpx.Response(200, json={"splits": [{"config": "default", "split": "train"}]})
    if request.url.path == "/api/datasets/some/data":
        return httpx.Response(200, json={"id": "some/data"})
    if request.url.path != "/rows":
        return httpx.Response(503)
    features = [{"name": n, "type": {"_type": "Value"}} for n in ("text", "label")]
    start, length = (int(request.url.params[k]) for k in ("offset", "length"))
    rows = [{"row": {"text": r["question"], "label": r["answer"]}} for r in ROWS][start : start + length]
    return httpx.Response(200, json={"features": features, "rows": rows, "num_rows_total": len(ROWS)})


async def test_confirming_a_licence_later_reaches_the_rows_already_stored(settings, gpu: GpuClient) -> None:
    served_by = httpx.AsyncClient(transport=httpx.MockTransport(dataset_with_no_licence))
    async with running(settings, gpu, hub_http=served_by) as api:
        client = browser(api)
        own = await make(client, rows=ROWS[:1])
        gather = {"source": "hugging_face", "dataset": "some/data", "rows": 120}
        gather |= {"question_column": "text", "answer_column": "label"}
        path = f"{V1}/own-ai/{own}/gather"
        assert (await client.post(path, json=gather)).status_code == 201
        run = (await train(client, own, ways=["simple"]))["id"]
        found = await until(client, run, "needs_you", "failed", "done")
        assert "states no licence" in steps(found)["open_to_users"]["error"], found
        assert (await client.post(path, json=gather | {"may_use": True})).status_code == 201
        run = (await train(client, own, ways=["simple"]))["id"]
        found = await until(client, run, "needs_you", "failed", "done")
        assert found["status"] == "needs_you", found


async def test_the_writing_project_opens_when_token_factory_answers(settings, gpu: GpuClient) -> None:
    def data(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("dataset") != PROJECTS[1]["dataset"]:
            return httpx.Response(503)
        if request.url.path == "/splits":
            return httpx.Response(200, json={"splits": [{"config": "default", "split": "train"}]})
        features = [{"name": n, "type": {"_type": "Value"}} for n in PROJECTS[1]["columns"]]
        pairs = [(r["question"], f"Good {r['question']}") for r in ROWS]
        start, length = (int(request.url.params[k]) for k in ("offset", "length"))
        rows = [{"row": {"instruction": q, "response": a}} for q, a in pairs][start : start + length]
        return httpx.Response(200, json={"features": features, "rows": rows, "num_rows_total": len(pairs)})

    served_by = httpx.AsyncClient(transport=httpx.MockTransport(data))
    async with running(settings, gpu, token_factory().llm(), hub_http=served_by) as api:
        # The attempt that brings the rows starts the calls that open the writing project.
        while api.app.state.own.tasks:
            await asyncio.gather(*api.app.state.own.tasks)
        card = await browser(api).get(f"{V1}/own-ai/{PROJECTS[1]['slug']}/card")
        assert card.status_code == 200 and card.json()["way"] == "instructions", card.text


async def test_the_report_counts_tokens_and_only_a_finished_job_counts_as_run(
    world: World, gpu: GpuClient
) -> None:
    async with running(world.settings, gpu, token_factory().llm(), **world.stands_in()) as api:
        api.app.state.own.poll_s = 0.02
        client = await admin_who_may_rent(api)
        own = await make(client)
        run = (await train(client, own, ways=["instructions"], rounds=1))["id"]
        await until(client, run, "needs_you")
        await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": True})
        found = await until(client, run, "done", "failed")
        assert steps(found)["report"]["facts"]["spent_usd"] > 0, found
        assert (await seen(client, own))["models"][0]["spent_usd"] > 0

        async def has_run() -> bool:
            return (await client.get(f"{V1}/spending")).json()["has_run_on_nebius"]

        run, job = await job_at_work(world, client, own)
        job.state, job.code = "failed", "ImagePull"
        await until(client, run, "done", "failed", "needs_you")
        assert not await has_run()
        run, job = await job_at_work(world, client, own)
        job_writes(world, job.spec.run)
        job.state = "done"
        await until(client, run, "needs_you")
        await api.app.state.own.rentals.beat(datetime.now(UTC))
        assert await has_run()


async def test_an_opening_lost_to_a_restart_says_so_and_the_old_key_goes_on_working(
    world: World, app: Api
) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    slug, by_way = await both_ways(world, client, own)
    live = f"{V1}/own-ai/{own}/live"
    key = (await client.post(live, json={"model_id": by_way["simple"]})).json()["access_key"]
    async with app.app.state.sessions() as session:
        model = await session.get(OwnModel, uuid.UUID(by_way["trained"]))
        model.status = "tested"
        model.results = {name: found for name, found in model.results.items() if name != "replayed"}
        await session.commit()

    opening = await client.post(live, json={"model_id": by_way["trained"]})
    assert opening.status_code == 200, opening.text
    assert await asked(app, slug, key) == 200, "the old key, while the endpoint starts"

    async def error() -> str | None:
        async with app.app.state.sessions() as session:
            return (await session.get(OwnModel, uuid.UUID(by_way["trained"]))).error

    async with app.app.state.sessions() as session:
        run = await session.scalar(select(WorkflowRun).where(WorkflowRun.own_ai_id == uuid.UUID(own)))
        was, run.status = run.status, "running"
        await session.commit()
        await recover_openings(app.app.state.own)
        assert await error() is None, "the run that is picked up again checks it"
        run.status = was
        await session.commit()
    async with running(world.settings, app.app.state.gpu, **world.stands_in()):
        assert await error() == RESTARTED

    again = await client.post(live, json={"model_id": by_way["trained"]})
    assert again.status_code == 200, again.text
    (await machines(world, len(world.cloud.machines)))[-1].state = "running"
    # Watched in the database: asking again and again runs into the limit on questions.
    opened = hashlib.sha256(again.json()["access_key"].encode()).hexdigest()
    for _ in range(200):
        async with app.app.state.sessions() as session:
            if (await session.get(OwnAi, uuid.UUID(own))).access_key_hash == opened:
                break
        await asyncio.sleep(0.05)
    assert await asked(app, slug, again.json()["access_key"]) == 200
    assert await asked(app, slug, key) != 200, "the old key stops once the model is open"


async def test_of_two_presses_of_open_the_newer_key_is_the_one_that_works(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    slug, by_way = await both_ways(world, client, own)
    async with app.app.state.sessions() as session:
        model = await session.get(OwnModel, uuid.UUID(by_way["trained"]))
        model.status = "tested"
        model.results = {name: found for name, found in model.results.items() if name != "replayed"}
        await session.commit()
    (await machines(world, len(world.cloud.machines)))[-1].state = "running"
    parked, release = asyncio.Event(), asyncio.Event()

    async def first_question_waits(request: httpx.Request) -> httpx.Response:
        if not parked.is_set():
            parked.set()
            await release.wait()
        return served(request)

    own_ai = app.app.state.own
    own_ai.endpoint_http = httpx.AsyncClient(transport=httpx.MockTransport(first_question_waits))
    live = f"{V1}/own-ai/{own}/live"
    body = {"model_id": by_way["trained"]}
    # The first press's check is still asking its questions when the second's opens the model.
    first = (await client.post(live, json=body)).json()["access_key"]
    await asyncio.wait_for(parked.wait(), 5)
    [older] = own_ai.tasks
    second = (await client.post(live, json=body)).json()["access_key"]
    await asyncio.wait_for(asyncio.gather(*(own_ai.tasks - {older})), 5)
    release.set()
    await asyncio.wait_for(older, 5)
    assert await asked(app, slug, second) == 200
    assert await asked(app, slug, first) == 403
