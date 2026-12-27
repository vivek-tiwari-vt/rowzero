""" "Train your own AI" through the running app: the whole chain, the ways, the referee, access and removal."""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from cryptography.fernet import Fernet
from fakes import FakeCloud
from pydantic import SecretStr
from sqlalchemy import delete, func, select
from test_access import add_business, browser, sign_up

from app.config import Settings
from app.models.entities import OwnAi, OwnExample, OwnModel, Rental, Team, WorkflowRun
from app.services.accounts import remove_expired_demo_teams
from app.services.gpu_client import GpuClient
from app.services.own_ai.bucket import Bucket
from app.services.own_ai.ready_made import PROJECTS
from app.services.seeder import load_templates
from app.services.tracing import recorder
from conftest import DATASETS_DIR, Api, ScriptedTokenFactory, running
from tests.test_nebius_cloud import FakeS3

V1 = "/api/v1"
ROWS = json.loads((Path(__file__).parent / "data/own_ai/messages.json").read_text())
TOPICS = sorted({row["answer"] for row in ROWS})
DEMO = "fintech_checkout"
BASE = "Qwen/Qwen3-1.7B"
ANSWER = {row["question"]: row["answer"] for row in ROWS}


def hub(request: httpx.Request) -> httpx.Response:
    if request.url.path != f"/api/models/{BASE}":
        return httpx.Response(503)
    return httpx.Response(
        200,
        json={
            "id": BASE,
            "safetensors": {"total": 1_700_000_000, "totalFileSize": 3_400_000_000},
            "config": {"architectures": ["Qwen3ForCausalLM"], "model_type": "qwen3"},
            "cardData": {"license": "apache-2.0"},
            "sha": "abc123",
        },
    )


def served(request: httpx.Request) -> httpx.Response:
    """The endpoint of a trained model: it answers every known message as the training job did."""
    question = json.loads(request.content)["messages"][-1]["content"]
    return httpx.Response(
        200,
        json={
            "id": "c",
            "object": "chat.completion",
            "created": 0,
            "model": "own",
            "choices": [
                {
                    "index": 0,
                    "finish_reason": "stop",
                    "message": {"role": "assistant", "content": ANSWER[question]},
                }
            ],
        },
    )


class World:
    """The running app with a fake Nebius and bucket, a fake Hugging Face and a fake endpoint."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        settings.gpu_spend_limit_usd = 100
        settings.nebius_installation = "test"
        settings.nebius_region = "eu-north1"
        settings.secrets_key = SecretStr(Fernet.generate_key().decode())
        self.cloud = FakeCloud(clock=lambda: datetime.now(UTC))
        self.s3 = FakeS3()

    def stands_in(self) -> dict[str, Any]:
        return {
            "cloud": self.cloud,
            "bucket": Bucket(self.s3, "b"),
            "hub_http": httpx.AsyncClient(transport=httpx.MockTransport(hub)),
            "endpoint_http": httpx.AsyncClient(transport=httpx.MockTransport(served)),
        }


@pytest.fixture
def world(settings: Settings) -> World:
    return World(settings)


@pytest.fixture
async def app(world: World, gpu: GpuClient) -> AsyncIterator[Api]:
    async with running(world.settings, gpu, **world.stands_in()) as started:
        started.app.state.own.poll_s = 0.02
        yield started


async def make(client: httpx.AsyncClient, slug: str = DEMO, rows: list = ROWS) -> str:
    body = {"name": "Sort messages", "kind": "sort", "goal": "Sort a message by topic.", "answers": TOPICS}
    made = await client.post(f"{V1}/workspaces/{slug}/own-ai", json=body)
    assert made.status_code == 201, made.text
    own = made.json()["id"]
    added = await client.post(f"{V1}/own-ai/{own}/examples", json={"rows": rows})
    assert added.status_code == 201, added.text
    return own


async def train(client: httpx.AsyncClient, own: str, **choices: Any) -> dict[str, Any]:
    estimate = (await client.post(f"{V1}/own-ai/{own}/estimate", json=choices)).json()
    body = choices | {"approved_limit_usd": estimate["limit_usd"]}
    started = await client.post(f"{V1}/own-ai/{own}/train", json=body)
    assert started.status_code == 202, started.text
    return started.json()


async def until(client: httpx.AsyncClient, run_id: str, *statuses: str) -> dict[str, Any]:
    async with asyncio.timeout(60):
        while True:
            run = (await client.get(f"{V1}/workflow-runs/{run_id}")).json()
            if run["status"] in statuses:
                return run
            await asyncio.sleep(0.05)


def steps(run: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {step["name"]: step for step in run["steps"]}


async def admin_who_may_rent(api: Api) -> httpx.AsyncClient:
    client = browser(api)
    team = (await sign_up(client, "owner@shop.test"))["team"]["id"]
    async with api.app.state.sessions() as session:
        (await session.get(Team, uuid.UUID(team))).can_rent = True
        await session.commit()
    return client


async def test_a_guest_is_refused_the_gpu_and_finishes_with_the_simple_way(app: Api) -> None:
    guest, other = browser(app), browser(app)
    own = await make(guest)
    estimate = await guest.post(f"{V1}/own-ai/{own}/estimate", json={"ways": ["trained"], "base": BASE})
    assert estimate.json()["cannot_rent"] == "sign_in" and not estimate.json()["can_rent"]

    run = await train(guest, own, ways=["simple", "instructions", "trained"], base=BASE)
    run = await until(guest, run["id"], "needs_you", "failed", "done")
    done = steps(run)
    assert run["status"] == "needs_you", run
    assert done["agree_cost"]["status"] == done["train_on_gpu"]["status"] == "skipped"
    assert done["train_on_gpu"]["error"] == "Sign in to rent a GPU."
    assert done["score_before"]["status"] == "skipped", "no Token Factory key"
    assert [s["way"] for s in done["sit_exam"]["facts"]["scores"]] == ["simple"]
    assert done["set_exam_aside"]["facts"]["exam"] == 24
    assert done["referee"]["facts"]["outcome"] != "blocked"

    answered = await guest.post(f"{V1}/workflow-runs/{run['id']}/answer", json={"go": True})
    assert answered.status_code == 200, answered.text
    assert (await until(guest, run["id"], "done", "failed"))["status"] == "done"

    seen = (await guest.get(f"{V1}/own-ai/{own}")).json()
    assert seen["live_id"] and seen["awake"] == "always"
    card = (await browser(app).get(f"{V1}/own-ai/{seen['slug']}/card")).json()
    assert card["way"] == "simple" and card["exam_rows"] == 24
    assert card["samples"] == [], "a person's own messages are never shown to the public"
    asked = await browser(app).post(f"{V1}/own-ai/{seen['slug']}/ask", json={"question": "I lost my card"})
    assert asked.json()["answer"] == "card lost", asked.text

    # The access key is shown once and only its hash is kept; a wrong one is refused.
    live = await guest.post(f"{V1}/own-ai/{own}/live", json={"model_id": seen["live_id"]})
    key = live.json()["access_key"]
    async with app.app.state.sessions() as session:
        stored = await session.get(OwnAi, uuid.UUID(own))
        assert stored.access_key_hash and key != stored.access_key_hash
    for sent, status in ((key, 200), ("wrong", 403)):
        reply = await browser(app, authorization=f"Bearer {sent}").post(
            f"{V1}/own-ai/{seen['slug']}/ask", json={"question": "where is my parcel"}
        )
        assert reply.status_code == status, reply.text

    down = {"is_good": False, "question": "mail a@b.com about it", "answer": "refund"}
    assert (await browser(app).post(f"{V1}/own-ai/{seen['slug']}/thumbs", json=down)).status_code == 204
    async with app.app.state.sessions() as session:
        flagged = await session.scalar(select(OwnExample).where(OwnExample.source == "correction"))
        assert flagged.state == "flagged" and "a@b.com" not in flagged.question

    # A copy inside a public demo is its maker's only.
    for path in (f"/own-ai/{own}", f"/own-ai/{own}/examples", f"/workflow-runs/{run['id']}"):
        assert (await other.get(f"{V1}{path}")).status_code == 404, path
    listed = (await other.get(f"{V1}/workspaces/{DEMO}/own-ai")).json()
    assert own not in [entry["id"] for entry in listed]
    model = seen["models"][0]["id"]
    claim = f"{V1}/own-models/{model}/claim"
    assert (await other.post(claim, json={"text": "97"})).status_code == 404

    # "This AI scores 97" is blocked with the real figure; a tampered score is caught before opening.
    verdict = (await guest.post(claim, json={"text": "this AI scores 7"})).json()
    assert verdict["outcome"] == "blocked" and verdict["real_score"] == card["score"]
    async with app.app.state.sessions() as session:
        stored = await session.get(OwnModel, uuid.UUID(model))
        stored.results = stored.results | {"exam": stored.results["exam"] | {"after": 7.0}}
        await session.commit()
    refused = await guest.post(f"{V1}/own-ai/{own}/live", json={"model_id": model})
    assert refused.status_code == 422 and "referee" in refused.json()["detail"]
    assert (await guest.get(f"{V1}/own-ai/{own}")).json()["models"][0]["status"] == "blocked"
    assert (await browser(app).get(f"{V1}/own-ai/{seen['slug']}/card")).status_code == 404

    assert (await guest.delete(f"{V1}/own-ai/{own}")).status_code == 204
    async with app.app.state.sessions() as session:
        for table in (OwnAi, OwnExample, OwnModel, WorkflowRun):
            assert await session.scalar(select(func.count()).select_from(table)) == 0, table.__name__


def job_writes(world: World, machine_run: str) -> None:
    """What train.py leaves in the bucket: right answers after training, one answer for all before."""
    prefix = f"runs/{machine_run}"
    asked = [
        json.loads(line) for line in world.s3.files[f"{prefix}/in/questions.jsonl"].decode().splitlines()
    ]
    for name, said in (("before", lambda q: TOPICS[0]), ("after", ANSWER.get)):
        lines = "".join(json.dumps({"id": r["id"], "answer": said(r["question"])}) + "\n" for r in asked)
        world.s3.files[f"{prefix}/out/answers_{name}.jsonl"] = lines.encode()
    progress = {"step": 10, "steps": 10, "learn_loss": 0.2, "tune_loss": 0.3}
    world.s3.files[f"{prefix}/out/progress/000010.json"] = json.dumps(progress).encode()
    used = {"seconds": {"training": 60}, "tokens_seen": 5000}
    world.s3.files[f"{prefix}/out/used.json"] = json.dumps(used).encode()
    world.s3.files[f"{prefix}/out/done.json"] = b"{}"


async def machines(world: World, count: int = 1) -> list:
    """The machines once Nebius has been asked for `count` of them."""
    async with asyncio.timeout(30):
        while True:
            if len(found := list(world.cloud.machines.values())) >= count:
                return found
            await asyncio.sleep(0.02)


async def test_a_trained_model_from_examples_to_open_with_a_restart_in_the_middle(
    world: World, gpu: GpuClient
) -> None:
    async with running(world.settings, gpu, **world.stands_in()) as first:
        first.app.state.own.poll_s = 0.02
        client = await admin_who_may_rent(first)
        own = await make(client)
        run = (await train(client, own, ways=["trained"], base=BASE))["id"]
        job = (await machines(world))[0]
        cookies = dict(client.cookies)
    assert job.holds_a_machine(), "a restart leaves the job running"
    assert not any(b'"answer"' in body for name, body in world.s3.files.items() if "questions" in name)

    async with running(world.settings, gpu, **world.stands_in()) as api:
        api.app.state.own.poll_s = 0.02
        client = browser(api)
        client.cookies.update(cookies)
        job.state = "running"
        job_writes(world, job.spec.run)
        found = await until(client, run, "needs_you", "failed", "done")
        done = steps(found)
        assert found["status"] == "needs_you", found
        assert done["train_on_gpu"]["facts"]["loss"] == [[10, 0.2, 0.3]]
        score = done["sit_exam"]["facts"]["scores"][0]
        assert score["after"] == 100 and score["before"] < 50 and score["outcome"] == "better"
        assert len(world.cloud.machines) == 1, "picked up again, not rented again"

        job.state = "done"
        assert (await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": True})).status_code == 200
        endpoint = (await machines(world, 2))[1]
        endpoint.state = "running"
        found = await until(client, run, "failed", "done")
        assert found["status"] == "done", found
        assert steps(found)["open_to_users"]["facts"]["agreed"] == 20
        seen = (await client.get(f"{V1}/own-ai/{own}")).json()
        assert seen["awake"] == "awake" and seen["models"][0]["referee"]["outcome"] != "blocked"
        reply = await browser(api).post(
            f"{V1}/own-ai/{seen['slug']}/ask", json={"question": ROWS[0]["question"]}
        )
        assert reply.json()["answer"] == ROWS[0]["answer"], reply.text
        spending = (await client.get(f"{V1}/spending")).json()
        assert [r["kind"] for r in spending["running"]] == ["endpoint"]

        # Nothing is deleted from under a machine Nebius has not confirmed as stopped.
        world.cloud.stops_fail = True
        assert (await client.delete(f"{V1}/own-ai/{own}")).status_code == 409
        body = {"password": "a-long-enough-password"}
        assert (await client.request("DELETE", f"{V1}/me", json=body)).status_code == 409
        world.cloud.stops_fail = False
        assert (await client.post(f"{V1}/own-ai/{own}/sleep")).json()["awake"] == "asleep"
        asleep = await browser(api).post(f"{V1}/own-ai/{seen['slug']}/ask", json={"question": "hello there"})
        assert asleep.status_code == 409
        assert (await client.post(f"{V1}/own-ai/{own}/wake")).json()["awake"] == "waking"
        assert (await client.post(f"{V1}/spending/stop-all")).json()["running"] == []
        assert (await client.request("DELETE", f"{V1}/me", json=body)).status_code == 200
        async with api.app.state.sessions() as session:
            assert await session.scalar(select(func.count()).select_from(OwnAi)) == 0
            assert await session.scalar(select(func.count()).select_from(Rental)) == 3


async def test_a_job_that_fails_for_capacity_leaves_the_other_ways(world: World, app: Api) -> None:
    client = await admin_who_may_rent(app)
    own = await make(client)
    world.cloud.refuse = "NotEnoughResources"
    run = await train(client, own, ways=["simple", "trained"], base=BASE)
    run = await until(client, run["id"], "needs_you", "failed", "done")
    done = steps(run)
    assert done["train_on_gpu"]["status"] == "skipped"
    assert "NotEnoughResources" in done["train_on_gpu"]["error"]
    assert [s["way"] for s in done["sit_exam"]["facts"]["scores"]] == ["simple"]


@pytest.mark.parametrize("how", ["a no", "the stop switch"])
async def test_the_machine_is_stopped_before_the_run_says_it_ended(world: World, app: Api, how: str) -> None:
    client = await admin_who_may_rent(app)
    # The stop switch of a public demo does not reach an owner's machine; see test_own_live_faults.py.
    slug = await add_business(client, load_templates(DATASETS_DIR), "corner_shop") if how != "a no" else DEMO
    own = await make(client, slug)
    run = (await train(client, own, ways=["trained"], base=BASE))["id"]
    job = (await machines(world))[0]
    if how == "a no":
        reply = await client.post(f"{V1}/workflow-runs/{run}/answer", json={"go": False})
        assert reply.json()["status"] == "stopped", reply.text
    else:
        assert (
            await client.put(f"{V1}/workspaces/{slug}/stop", json={"is_stopped": True})
        ).status_code == 200
        assert (await until(client, run, "needs_you", "failed"))["status"] == "needs_you"
    assert not job.holds_a_machine()


async def test_the_second_ai_judges_a_writing_job_and_spending_stops_at_the_limit(
    settings: Settings, gpu: GpuClient
) -> None:
    factory = ScriptedTokenFactory()

    def reply(body: dict) -> dict:
        system, user = body["messages"][0]["content"], body["messages"][1]["content"]
        if system.startswith("Two answers"):
            question = user.split("Question: ")[1].split("\n")[0]
            first, second = user.split("A: ")[1].split("\n\nB: ")
            worth = {f"Good {question}": 2, "Good reply": 1}
            return {"content": "A" if worth.get(first, 0) > worth.get(second, 0) else "B"}
        if "Examples:" in system:
            return {"content": "Good reply"}
        return {"content": "plain" if "text of the answer" in system else "no"}

    factory.replies = [reply] * 2000
    rows = [{"question": row["question"], "answer": f"Good {row['question']}"} for row in ROWS[:50]]
    async with running(settings, gpu, factory.llm()) as api:
        client = browser(api)
        body = {"name": "Our tone", "kind": "write", "goal": "Answer customers in our tone."}
        own = (await client.post(f"{V1}/workspaces/{DEMO}/own-ai", json=body)).json()["id"]
        await client.post(f"{V1}/own-ai/{own}/examples", json={"rows": rows})
        run = await train(client, own, ways=["instructions"], rounds=2)
        run = await until(client, run["id"], "needs_you", "failed", "done")
        assert run["status"] == "needs_you", run
        report = steps(run)["referee"]["facts"]
        assert {c["check"]: c["outcome"] for c in report["checks"]}["second_ai"] == "passed"
        assert report["recomputed_score"] == 100
        assert api.app.state.own.lm.budget.spent() > 0

        api.app.state.own.lm.budget.limit_usd = 0
        run = await train(client, await make(client), ways=["simple", "instructions"])
        run = await until(client, run["id"], "needs_you", "failed", "done")
        assert run["status"] == "needs_you", run
        assert "Token Factory limit" in steps(run)["score_before"]["error"]
        assert [s["way"] for s in steps(run)["sit_exam"]["facts"]["scores"]] == ["simple"]


def banking(request: httpx.Request) -> httpx.Response:
    """The dataset server with 150 small messages in the six topics of the sorting project."""
    if request.url.params.get("dataset") != "PolyAI/banking77":
        return httpx.Response(503)
    if request.url.path == "/splits":
        return httpx.Response(200, json={"splits": [{"config": "default", "split": "train"}]})
    names = [name.replace(" ", "_") for name in PROJECTS[0]["answers"]]
    features = [
        {"name": "text", "type": {"_type": "Value"}},
        {"name": "label", "type": {"_type": "ClassLabel", "names": names}},
    ]
    rows = [
        {"row": {"text": f"{row['question']} about {names[i % 6].replace('_', ' ')}", "label": i % 6}}
        for i, row in enumerate(ROWS * 2)
    ][:150]
    start, length = (int(request.url.params[k]) for k in ("offset", "length"))
    return httpx.Response(
        200, json={"features": features, "rows": rows[start : start + length], "num_rows_total": 150}
    )


async def test_bundled_sorter_is_ready_on_first_request_without_a_provider(
    settings: Settings, gpu: GpuClient
):
    settings.bundled_demo_sorter = True
    async with running(settings, gpu) as api:
        guest = browser(api)
        [project] = (await guest.get(f"{V1}/workspaces/{DEMO}/own-ai")).json()
        assert project["is_ready_made"] and project["slug"] == "sort-freight-messages"
        assert project["live_way"] == "simple" and project["examples"] == 90
        seen = (await guest.get(f"{V1}/own-ai/{project['id']}")).json()
        assert not seen["credits"] and not seen["models"][0]["can_download"]
        assert seen["models"][0]["referee"]["outcome"] == "caution"
        reply = await guest.post(
            f"{V1}/own-ai/{project['slug']}/ask", json={"question": "The carrier has cancelled the lane"}
        )
        assert reply.json()["answer"] == "route"
        assert not api.app.state.own.tasks


async def test_the_ready_made_project_is_open_to_everyone_and_can_only_be_looked_at(
    settings: Settings, gpu: GpuClient
) -> None:
    served_by = httpx.AsyncClient(transport=httpx.MockTransport(banking))
    async with running(settings, gpu, hub_http=served_by) as api:
        await asyncio.gather(*api.app.state.own.tasks)
        guest = browser(api)
        listed = (await guest.get(f"{V1}/workspaces/{DEMO}/own-ai")).json()
        assert [(e["slug"], e["is_ready_made"], e["live_way"]) for e in listed] == [
            ("sort-customer-messages", True, "simple")
        ]
        own = listed[0]["id"]
        card = (await guest.get(f"{V1}/own-ai/sort-customer-messages/card")).json()
        assert 0 < card["guess_score"] < card["low"]
        assert len(card["learned_by_answer"]) == 6 and min(card["learned_by_answer"].values()) > 0
        assert len(set(card["samples"])) == 3 and max(map(len, card["samples"])) <= 140
        [model] = (await guest.get(f"{V1}/own-ai/{own}")).json()["models"]
        checks = {check["check"]: check["outcome"] for check in model["referee"]["checks"]}
        assert checks.pop("enough_rows") == "caution", "the stand-in is small"
        assert len(checks) == 5 and set(checks.values()) == {"passed"} and "beats_guess" in checks
        exam = f"{V1}/own-ai/{own}/exam"
        rows = (await guest.get(exam, params={"model_id": model["id"], "limit": 240})).json()
        assert len(rows) == card["exam_rows"] and all(
            row["before"] is None and row["is_right_before"] is None for row in rows
        )
        assert any(row["is_right_after"] for row in rows)
        assert not set(card["samples"]) & {row["question"] for row in rows}
        unknown = await guest.get(exam, params={"model_id": own})
        assert unknown.status_code == 404
        refused = await guest.delete(f"{V1}/own-ai/{own}")
        assert refused.status_code == 403 and "copy" in refused.json()["detail"]
        copied = await guest.post(f"{V1}/own-ai/{own}/copy")
        assert copied.status_code == 201 and copied.json()["examples"] > 100, copied.text
        assert (await browser(api).get(f"{V1}/own-ai/{copied.json()['id']}")).status_code == 404
        # The card says what the live model learned from, whatever became of the examples since.
        async with api.app.state.sessions() as session:
            await session.execute(delete(OwnExample).where(OwnExample.answer == PROJECTS[0]["answers"][0]))
            await session.commit()
        again = (await guest.get(f"{V1}/own-ai/sort-customer-messages/card")).json()
        assert again["learned_by_answer"] == card["learned_by_answer"]


async def test_removing_a_business_or_an_old_sample_team_takes_its_own_ais(app: Api) -> None:
    client = await admin_who_may_rent(app)
    source = load_templates(DATASETS_DIR)
    slug = await add_business(client, source, "corner_shop")
    sample = browser(app)
    assert (await sample.post(f"{V1}/auth/try-team")).status_code == 200
    # The second is a copy inside a public demo, owned by the sample team.
    for maker, business in ((client, slug), (sample, DEMO)):
        run = await train(maker, await make(maker, business), ways=["simple"])
        await until(maker, run["id"], "needs_you")
    assert (await client.delete(f"{V1}/workspaces/{slug}")).status_code == 204
    async with app.app.state.sessions() as session:
        later = datetime.now(UTC) + timedelta(days=2)
        await remove_expired_demo_teams(session, later)
        for table in (OwnAi, OwnExample, OwnModel, WorkflowRun):
            assert await session.scalar(select(func.count()).select_from(table)) == 0, table.__name__


async def test_the_exam_shows_what_training_changed_first(app: Api) -> None:
    guest = browser(app)
    own = await make(guest)

    def row(key: str, answer: str, before: str, after: str) -> dict[str, str]:
        return {"id": key, "question": key, "answer": answer, "before": before, "after": after}

    exam = [row("a", "x", "x", "x"), row("b", "x", "y", "x"), row("c", "x", "x", "y")]
    second = {"votes": {"b": "new", "c": "start"}}
    async with app.app.state.sessions() as session:
        results = {"exam": {"before": 50}, "second_ai": second}
        model = OwnModel(
            own_ai_id=uuid.UUID(own),
            number=1,
            way="instructions",
            recipe={},
            status="tested",
            results=results,
            exam_answers=exam,
        )
        session.add(model)
        await session.commit()

    async def shown() -> list[dict[str, Any]]:
        reply = await guest.get(f"{V1}/own-ai/{own}/exam", params={"model_id": str(model.id)})
        assert reply.status_code == 200, reply.text
        return reply.json()

    found = [(r["question"], r["is_right_before"], r["is_right_after"], r["vote"]) for r in await shown()]
    assert found == [("b", False, True, None), ("c", True, False, None), ("a", True, True, None)]
    async with app.app.state.sessions() as session:
        (await session.get(OwnAi, uuid.UUID(own))).kind = "write"
        await session.commit()
    found = [(r["question"], r["is_right_before"], r["is_right_after"], r["vote"]) for r in await shown()]
    assert found == [("b", None, None, "new"), ("c", None, None, "start"), ("a", None, None, None)]
    # Nothing asked before training: the wrong answers first.
    async with app.app.state.sessions() as session:
        (await session.get(OwnAi, uuid.UUID(own))).kind = "sort"
        stored = await session.get(OwnModel, model.id)
        # Stored in another order than by name, which is the order to keep.
        stored.exam_answers = [r | {"before": None} for r in exam[::-1]]
        await session.commit()
    assert [r["question"] for r in await shown()] == ["c", "b", "a"]


async def test_the_steps_of_a_private_training_run_are_its_owners(app: Api) -> None:
    guest, other = browser(app), browser(app)
    own = await make(guest, rows=ROWS[:7])  # too few: the run fails
    started = await guest.post(f"{V1}/own-ai/{own}/train", json={"ways": ["simple"], "approved_limit_usd": 0})
    assert started.status_code == 202, started.text
    run = await until(guest, started.json()["id"], "failed", "needs_you", "done")
    assert run["status"] == "failed"
    await recorder.flush()

    async def seen(by: httpx.AsyncClient) -> tuple[int, list[str]]:
        found = (await by.get(f"{V1}/observability")).json()
        listed = [r["workflow"] for r in found["failed"] + found["slowest"]]
        return (await by.get(f"{V1}/runs/{run['trace_id']}")).status_code, listed

    status, listed = await seen(guest)
    assert status == 200 and "train_own_ai" in listed
    status, listed = await seen(other)
    assert status == 404 and "train_own_ai" not in listed
    # Removing the AI removes its runs, and with them what said whose the steps were.
    assert (await guest.delete(f"{V1}/own-ai/{own}")).status_code == 204
    assert (await seen(other))[0] == 404
