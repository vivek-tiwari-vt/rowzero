"""Generated examples must earn their place on real validation questions for this run and method."""

import json
import uuid
from dataclasses import replace
from types import SimpleNamespace

import pytest
from test_own_costs import choose, cost, model, work
from test_own_examples import rows, sentence
from test_own_live import BASE, ROWS, World, admin_who_may_rent, make, steps, train, until
from test_own_ways import rows as learnable

from app.config import Settings
from app.models.entities import OwnAi, OwnExample
from app.services.gpu_client import GpuClient
from app.services.own_ai import examples, store
from app.services.workflows import train_own_ai as workflow
from conftest import ScriptedTokenFactory, running

MESSAGES = [
    {"question": r["answer"] + " " + sentence(i), "answer": r["answer"]} for i, r in enumerate(ROWS * 2)
]


def test_the_simple_sorter_requires_real_support_and_a_paired_gain() -> None:
    answers = ["refund", "delivery"]
    learn, tune = rows(80), learnable(40, 2, answers)
    written = [replace(r, source="made_up") for r in learnable(60, 3, answers)]
    parts = examples.Split(learn, tune, [])
    assert workflow._raises_tune(parts, written, answers)
    assert not workflow._raises_tune(replace(parts, tune=tune[:12]), written, answers)
    assert not workflow._raises_tune(replace(parts, learn=learn[:18]), written, answers)
    assert not workflow._raises_tune(replace(parts, tune=tune[::2]), written, answers)
    assert not workflow._raises_tune(replace(parts, tune=written), written, answers)
    assert not workflow._raises_tune(replace(parts, learn=learn + written), written, answers)
    assert not workflow._raises_tune(replace(parts, learn=learnable(80, 4, answers)), written, answers)


def test_a_lucky_fix_or_a_worse_class_is_not_a_win(monkeypatch: pytest.MonkeyPatch) -> None:
    answers = ["refund", "delivery", "other"]
    parts = examples.Split(rows(90, answers), rows(60, answers, start=100), [])
    written = rows(10, answers, source="made_up", start=200)
    truth = [r.answer for r in parts.tune]

    def tries(before: list, after: list) -> bool:
        replies = iter((before, after))
        monkeypatch.setattr(
            workflow.ways, "fit", lambda *_: SimpleNamespace(answer_many=lambda _: next(replies))
        )
        return workflow._raises_tune(parts, written, answers)

    assert not tries(["delivery", *truth[1:]], truth)
    missed_refunds = ["delivery" if answer == "refund" else answer for answer in truth]
    assert tries(missed_refunds, truth)
    assert not tries(missed_refunds, ["other", *truth[1:]])


def test_generated_questions_cost_tokens_but_are_never_priced_as_lora_training_rows() -> None:
    base = model(4_020_000_000)
    plain = cost(base, work(), choose("simple", "trained"))
    more = cost(base, work(), choose("simple", "trained", written_examples=500))
    assert more.learning_examples == plain.learning_examples
    assert more.learning_tokens == plain.learning_tokens
    assert [line for line in more.lines if line.part != "write_examples"] == plain.lines
    assert more.high_usd > plain.high_usd


@pytest.mark.parametrize("approve", [True, False])
async def test_only_this_simple_fit_receives_the_approved_rows(
    settings: Settings, gpu: GpuClient, monkeypatch: pytest.MonkeyPatch, approve: bool
) -> None:
    world = World(settings)
    world.cloud.refuse = "NotEnoughResources"  # inspect the uploaded training data without running a job
    generated = ["generated refund", "disputed refund"]
    answers = {r["question"]: r["answer"] for r in MESSAGES}

    def reply(body: dict) -> dict:
        system, user = [m["content"] for m in body["messages"]]
        if system.startswith("You write training examples"):
            question = generated[0 if user.startswith("Example 1.") else 1]
            return {"content": json.dumps({"question": question, "answer": "refund"})}
        if user in generated:
            return {"content": "refund" if user == generated[0] else "delivery"}
        return {"content": answers.get(user, "no")}

    def decide(parts: examples.Split, written: list[examples.Row], labels: list[str]) -> bool:
        assert [row.question for row in written] == generated[:1]
        assert all(row.source == "typed" for row in parts.learn + parts.tune + parts.exam)
        return approve

    monkeypatch.setattr(workflow, "_raises_tune", decide)
    factory = ScriptedTokenFactory(replies=[reply] * 500)
    async with running(settings, gpu, factory.llm(), **world.stands_in()) as api:
        client = await admin_who_may_rent(api)
        own = await make(client, rows=MESSAGES)
        run = await train(
            client, own, ways=["simple", "instructions", "trained"], base=BASE, written_examples=2
        )
        done = steps(await until(client, run["id"], "needs_you", "failed", "done"))
        facts = done["write_examples"]["facts"]
        assert facts["used"] is approve
        assert facts["disagreed"] == facts["dropped"] == 1
        assert facts["by_reason"] == {"second_ai_disagrees": 1}
        [uploaded] = [body for path, body in world.s3.files.items() if path.endswith("/learn.jsonl")]
        assert all(json.loads(line)["question"] in answers for line in uploaded.splitlines())
        async with api.app.state.sessions() as session:
            project = await session.get(OwnAi, uuid.UUID(own))
            models = {m.way: m for m in await store.models_of(session, project)}
            assert models["simple"].results["written_used"] == int(approve)
            assert (
                models["instructions"].results["written_used"]
                == models["trained"].results["written_used"]
                == 0
            )
            assert all(q not in models["instructions"].recipe["prompt"] for q in generated)
            assert all(m.exam_seal == project.exam_seal for m in models.values())
            # A previous generated answer must never knock out a later real example or enter a new run.
            session.add(
                OwnExample(own_ai_id=project.id, question=generated[0], answer="refund", source="typed")
            )
            await session.flush()
            await store.apply_check(api.app.state.own, session, project)
            await store.apply_split(api.app.state.own, session, project)
            split = await store.parts_of(session, project)
            assert all(r.source == "typed" for r in split.learn + split.tune + split.exam)
            assert len(split.learn + split.tune + split.exam) == len(MESSAGES) + 1


@pytest.mark.parametrize(
    ("way", "messages", "reason"),
    [
        ("simple", ROWS, "real validation"),
        ("instructions", MESSAGES, "Only the simple"),
        ("simple", MESSAGES, "different model"),
    ],
)
async def test_generation_is_skipped_before_spending_if_it_cannot_be_validated(
    settings: Settings, gpu: GpuClient, way: str, messages: list, reason: str
) -> None:
    factory = ScriptedTokenFactory(replies=[{"content": "no"}] * 160, models=["nvidia/Nemotron-3.5-Super-VL"])
    async with running(settings, gpu, factory.llm()) as api:
        own = await make(api.client, rows=messages)
        run = await train(api.client, own, ways=[way], rounds=1, written_examples=2)
        done = steps(await until(api.client, run["id"], "needs_you", "failed", "done"))
        assert done["write_examples"]["status"] == "skipped"
        assert reason in done["write_examples"]["error"]
        assert not any(r["messages"][0]["content"].startswith("You write training") for r in factory.requests)
