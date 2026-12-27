""" "Train my own AI" (spec 9): examples, a sealed exam, up to three ways, the referee, and opening to users.

What a step leaves for a later one is stored, in the run or in the attempt's row, so a restart loses nothing
that was paid for.
"""

import asyncio
import json
import logging
import uuid
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from pydantic import SecretStr
from sqlalchemy import select

from app.config import REPO_ROOT
from app.models.entities import OwnAi, OwnExample, OwnModel, Rental, WorkflowRun
from app.schemas.own_ai import Estimate, TrainChoices, TrainStart
from app.schemas.workflows import STEPS, WorkflowSettings, WorkflowStep
from app.services.access import Viewer, is_public, require
from app.services.activity import utc
from app.services.nebius_llm import LlmUnavailable
from app.services.own_ai import examples, live, second_ai, store, ways
from app.services.own_ai.bucket import Pair, Question
from app.services.own_ai.instructions import (
    counted,
    improve,
    max_tokens,
    shown_examples,
    tune_score,
)
from app.services.own_ai.rentals import CloudError, JobSpec
from app.services.own_ai.scoring import by_answer, macro_f1, verdict
from app.services.workflows.engine import Context, Engine, Kind, NeedsYou, Skip, Stopped
from app.services.workspaces import Conflict, NotFound, Rejected, get_owned

logger = logging.getLogger(__name__)
NO_ANSWER = (Rejected, LlmUnavailable)
TRAIN_SCRIPT = REPO_ROOT / "services" / "trainer" / "train.py"
NO_KEY = "This needs a Token Factory key."
STOP_SWITCH = "The stop switch is on."
MIN_TUNE = 20
MIN_LEARN_PER_ANSWER = 10
MIN_TUNE_PER_ANSWER = 5
MIN_GAIN = 1.0  # macro-F1 points out of 100


class CostChanged(Conflict):
    """The limit approved is not the estimate's; `estimate` is the new one."""

    def __init__(self, estimate: Estimate) -> None:
        super().__init__("The cost is not the one you approved. Look at the new estimate.")
        self.estimate = estimate


async def begin(engine: Engine, who: Viewer, own_id: uuid.UUID, body: TrainStart) -> uuid.UUID:
    """Starts the run of an own AI; the cost in `body` was approved by the person."""
    own_ai = engine.own
    async with engine.claiming, engine.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        require(who, "train_models")
        if await store.is_training(session, own.id):
            raise Conflict("A training of this AI is not finished. Let it finish, or answer it.")
        if own.kind == "write" and "simple" in body.ways:
            raise Rejected("The simple way only sorts; choose another for a writing job.")
        choices = TrainChoices.model_validate(body.model_dump(include=set(TrainChoices.model_fields)))
        estimate, model = await store.cost(own_ai, session, who, own, choices)
        if model:
            has_account = await own_ai.hub_token(session, who) is not None
            if model.fit == "cannot" or (model.fit == "needs_account" and not has_account):
                raise Rejected(f"This model cannot be trained here: {', '.join(model.reasons)}.")
            if model.licence_use == "read_first" and not body.read_licence:
                raise Rejected("Read the model's licence and confirm that you have.")
        if abs(body.approved_limit_usd - estimate.limit_usd) > 1e-9:
            raise CostChanged(estimate)
        row = WorkflowRun(
            id=uuid.uuid4(),
            workspace_id=own.workspace_id,
            own_ai_id=own.id,
            kind="train_own_ai",
            trigger="button",
            actor_kind=who.kind,
            user_id=who.user.id if who.user else None,
            status="running",
            settings={
                "settings": WorkflowSettings().model_dump(),
                "args": choices.model_dump() | {"own_id": str(own.id)},
                "state": {
                    "approved_usd": body.approved_limit_usd,
                    "estimated": [estimate.low_usd, estimate.high_usd],
                },
                "seen": {"corrections": 0, "orders": 0},
            },
            steps=[
                WorkflowStep(name=n, status="waiting").model_dump(mode="json") for n in STEPS["train_own_ai"]
            ],
            trace_id=uuid.uuid4().hex,
        )
        session.add(row)
        store.note(session, "workflow_started", who, own, workspace, workflow="train_own_ai")
        await session.commit()
    engine.launch(row.id, who)
    return row.id


def _own_id(context: Context) -> uuid.UUID:
    return uuid.UUID(context.args["own_id"])


def _choices(context: Context) -> TrainChoices:
    return TrainChoices.model_validate({k: v for k, v in context.args.items() if k != "own_id"})


async def _own(context: Context, session: Any) -> OwnAi:
    own = await session.get(OwnAi, _own_id(context))
    if own is None:
        raise NotFound("The AI was removed.")
    return own


async def _models(context: Context, session: Any) -> list[OwnModel]:
    ids = [uuid.UUID(i) for i in context.state.get("models", {}).values()]
    return [model for i in ids if (model := await session.get(OwnModel, i))]


def _keep(context: Context, model: OwnModel) -> None:
    context.state["models"] = context.state.get("models", {}) | {model.way: str(model.id)}


@contextmanager
def _paying(context: Context) -> Iterator[list[float]]:
    """Adds what the Token Factory calls inside cost to the run's sum, also when they fail."""
    with counted() as costs:
        try:
            yield costs
        finally:
            context.state["token_usd"] = context.state.get("token_usd", 0.0) + sum(costs)


def _charge(model: OwnModel, costs: list[float]) -> None:
    if costs:
        spent = model.results.get("spent_usd") or 0.0
        model.results = model.results | {"spent_usd": spent + sum(costs)}


async def _switched_off(context: Context, session: Any) -> bool:
    """The stop switch of a public demo is anyone's to press, so it does not reach an owner's machines."""
    workspace = await context.workspace(session)
    return workspace.is_stopped and not is_public(workspace)


async def gather_examples(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        rows = await store.examples_of(session, await _own(context, session))
    by_source: dict[str, int] = {}
    for row in rows:
        if row.state != "removed":
            by_source[row.source] = by_source.get(row.source, 0) + 1
    if not by_source:
        raise Rejected("Add examples first.")
    return {"by_source": by_source}


async def check_examples(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        facts = await store.apply_check(context.engine.own, session, await _own(context, session))
        await session.commit()
    return facts


async def set_exam_aside(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        facts = await store.apply_split(context.engine.own, session, await _own(context, session))
        await session.commit()
    return facts


async def write_examples(context: Context) -> dict[str, Any]:
    """Only the simple sorter can use examples validated by its own paired comparison."""
    own_ai, choices = context.engine.own, _choices(context)
    if not choices.written_examples:
        raise Skip("No written examples were asked for.")
    if "simple" not in choices.ways:
        raise Skip("Only the simple sorter can test extra examples against the same model without them.")
    if not own_ai.lm.llm.connected:
        raise Skip(NO_KEY)
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        parts = await store.parts_of(session, own)
        room = store.MAX_EXAMPLES - len(await store.examples_of(session, own))
    if own.kind != "sort":
        raise Skip("Written examples can only be tested on a sorting job.")
    if room <= 0:
        raise Skip("There is no room for more examples.")
    if not _enough_real(parts, own.answers):
        raise Skip(
            f"Extra examples need {MIN_TUNE} real validation rows in total and at least "
            f"{MIN_LEARN_PER_ANSWER} learning and {MIN_TUNE_PER_ANSWER} validation rows per answer."
        )
    try:
        if own_ai.lm.llm.model("fast") == own_ai.lm.llm.model("reasoning"):
            raise Skip("A different model must check the written answers.")
        with _paying(context):
            made, disagreed = await second_ai.write_examples(
                own_ai.lm,
                own.kind,
                own.goal,
                own.answers,
                shown_examples(parts.learn),
                min(choices.written_examples, room),
            )
    except NO_ANSWER as error:
        raise Skip(str(error)) from error
    agreed = [row for row in made if row.id not in disagreed]
    async with own_ai.heavy:
        clean = await asyncio.to_thread(examples.scrubbed, agreed, own_ai.settings.pii_hash_secret.encode())
        kept, by_reason = await asyncio.to_thread(
            examples.screen_written, clean, parts.learn, parts.tune + parts.exam
        )
        used = await asyncio.to_thread(_raises_tune, parts, kept, own.answers)
    if len(agreed) < len(made):
        by_reason["second_ai_disagrees"] = len(made) - len(agreed)
    if used:
        accepted = [
            OwnExample(
                own_ai_id=own.id, question=row.question, answer=row.answer, source="made_up", part="learn"
            )
            for row in kept
        ]
        async with context.engine.sessions() as session:
            session.add_all(accepted)
            await session.commit()
        context.state["simple_written"] = [str(row.id) for row in accepted]
    return {
        "asked": choices.written_examples,
        "written": len(made),
        "dropped": sum(by_reason.values()),
        "by_reason": by_reason,
        "disagreed": len(made) - len(agreed),
        "used": used,
    }


def _enough_real(parts: examples.Split, answers: list[str]) -> bool:
    """Check support before paying for generation. The exam never participates."""
    learn = Counter(r.answer for r in parts.learn if r.source != "made_up")
    tune = Counter(r.answer for r in parts.tune if r.source != "made_up")
    return (
        learn.total() == len(parts.learn)
        and tune.total() == len(parts.tune) >= MIN_TUNE
        and all(learn[a] >= MIN_LEARN_PER_ANSWER and tune[a] >= MIN_TUNE_PER_ANSWER for a in answers)
    )


def _raises_tune(parts: examples.Split, written: list[examples.Row], answers: list[str]) -> bool:
    """Require a material paired gain without trading away any class's F1."""
    if not written or not _enough_real(parts, answers) or any(row.answer not in answers for row in written):
        return False
    truth = {row.id: row.answer for row in parts.tune}
    questions = [row.question for row in parts.tune]
    before, after = [
        dict(zip(truth, ways.fit(learn, parts.tune, answers).answer_many(questions), strict=True))
        for learn in (parts.learn, parts.learn + written)
    ]
    if macro_f1(truth, after) - macro_f1(truth, before) < MIN_GAIN:
        return False
    old, new = by_answer(truth, before), by_answer(truth, after)
    return all(new[a] >= old[a] for a in answers) and verdict(truth, before, after) == "better"


async def score_before(context: Context) -> dict[str, Any]:
    """The plain instructions on the exam. A trained model is asked before training by its own job."""
    if "instructions" not in _choices(context).ways:
        return {}
    own_ai = context.engine.own
    if not own_ai.lm.llm.connected:
        raise Skip(NO_KEY)
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        exam = (await store.parts_of(session, own)).exam
    prompt = ways.recipe_prompt(own.kind, own.goal, own.answers)
    try:
        with _paying(context):
            said = await own_ai.lm.answers(prompt, exam, max_tokens(own.kind))
    except NO_ANSWER as error:
        raise Skip(str(error)) from error
    if own.kind == "write":
        context.state["before"] = said
        return {}
    listed = {i: ways.read_answer(text, own.answers) for i, text in said.items()}
    context.state["before"] = listed
    return {"instructions": macro_f1({row.id: row.answer for row in exam}, listed)}


async def agree_cost(context: Context) -> dict[str, Any]:
    choices = _choices(context)
    if "trained" not in choices.ways:
        raise Skip("No GPU is rented for the chosen ways.")
    own_ai = context.engine.own
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        if own.kind == "write" and not own_ai.lm.llm.connected:
            raise Skip("A writing job is judged by the second AI. " + NO_KEY)
        # Generation has already been paid for. The GPU sees only real examples.
        final = choices.model_copy(update={"written_examples": 0})
        estimate, _ = await store.cost(own_ai, session, context.actor, own, final)
    if not estimate.can_rent:
        raise Skip(live.CANNOT.get(estimate.cannot_rent, "The model fits no GPU of this region."))
    approved = context.state["approved_usd"]
    facts = estimate.model_dump(mode="json")
    if estimate.limit_usd > approved + 1e-9:
        named = (context.state.get("answer") or {}).get("approved_limit_usd")
        if not (context.approved() and named == estimate.limit_usd):
            raise NeedsYou(facts | {"approved_usd": approved})
        approved = context.state["approved_usd"] = estimate.limit_usd
    context.state["estimated"] = [estimate.low_usd, estimate.high_usd]
    return facts | {"approved_usd": approved}


async def _fail_model(context: Context, model_id: uuid.UUID, reason: str) -> None:
    async with context.engine.sessions() as session:
        if model := await session.get(OwnModel, model_id):
            model.status, model.error = "failed", reason[:200]
            await session.commit()
    _leave_out(context, model_id)


def _leave_out(context: Context, model_id: uuid.UUID) -> None:
    models = context.state.get("models", {})
    context.state["models"] = {w: i for w, i in models.items() if i != str(model_id)}


async def train_on_gpu(context: Context) -> dict[str, Any]:
    asked = next(step for step in context.steps if step.name == "agree_cost")
    if asked.status == "skipped":
        raise Skip(asked.error)
    model_id = context.step.facts.get("model_id")
    if model_id is None:
        model_id = await _rent(context)
    model_id = uuid.UUID(str(model_id))
    try:
        return await _follow(context, model_id)
    except (Stopped, NeedsYou, Skip):
        raise
    except Exception:
        # Nothing will read this job's result any more, so it must not go on costing.
        await context.engine.own.rentals.stop_all(
            datetime.now(UTC), context.actor, own_ai_ids=[_own_id(context)], kind="job"
        )
        await _fail_model(context, model_id, "The training job could not be followed, so it was stopped.")
        raise


async def _rent(context: Context) -> uuid.UUID:
    """Sends the files and asks for the machine. The run stores what to find it by before the machine is asked."""
    own_ai, choices = context.engine.own, _choices(context)
    if own_ai.bucket is None:
        raise Skip("No Nebius bucket is connected.")
    async with context.engine.sessions() as session:
        if await _switched_off(context, session):
            raise NeedsYou({"reason": STOP_SWITCH})
        own = await _own(context, session)
        parts = await store.parts_of(session, own)
        judged, revision = await store.judged_base(own_ai, session, context.actor, choices.base)
        estimate, _ = await store.cost(
            own_ai, session, context.actor, own, choices.model_copy(update={"written_examples": 0})
        )
        if estimate.chosen is None:
            raise Skip("The model fits no GPU of this region.")
        token = None
        if judged.fit == "needs_account":
            token = await own_ai.hub_token(session, context.actor)
        # Never use the sealed answers to choose a generation limit.
        longest = max(len(row.answer) for row in parts.learn + parts.tune)
        recipe = {
            "base": choices.base,
            "revision": revision,
            "prompt": ways.recipe_prompt(own.kind, own.goal, own.answers),
            "max_new_tokens": min(longest // 2 + 8, 1024),
            "rounds": choices.rounds,
        }
        gigabytes = live.disk_gb(judged.file_bytes or 2 * judged.weights)
        stored = recipe | {
            "gpu": estimate.chosen.gpu,
            "disk_gb": gigabytes,
            "weights": judged.weights,
            "licence_use": judged.licence_use,
            "is_gated": token is not None,
        }
        model = await store.new_model(session, own, "trained", stored, parts.learn, base=choices.base)
        model.weights_path = model.id.hex
        model.results = model.results | dict(
            zip(("estimated_low_usd", "estimated_high_usd"), context.state["estimated"], strict=True)
        )
        await session.commit()
    _keep(context, model)
    context.state["rented"] = str(model.id)
    run = model.weights_path
    pairs = [[Pair(r.id, r.question, r.answer) for r in part] for part in (parts.learn, parts.tune)]
    questions = [Question(r.id, r.question) for r in parts.tune + parts.exam]
    script = await asyncio.to_thread(TRAIN_SCRIPT.read_bytes)
    held = {}
    try:
        await own_ai.bucket.put_run(run, recipe, *pairs, questions, script)
        await context.save({"model_id": str(model.id)})
        if token:
            name = f"rowzero-hf-{model.id.hex[:12]}"
            held["HF_TOKEN"] = await own_ai.rentals.cloud.add_secret(name, "HF_TOKEN", SecretStr(token))
    except (BotoCoreError, ClientError, CloudError) as error:
        reason = "Nebius did not take the training files, so no GPU was rented."
        await _fail_model(context, model.id, reason)
        raise Skip(reason) from error
    try:
        rental = await own_ai.rentals.start(
            datetime.now(UTC),
            context.actor,
            own_ai_id=own.id,
            own_ai_name=own.name,
            own_model_id=model.id,
            machine=JobSpec(gpu=stored["gpu"], run=run, disk_gb=gigabytes, secrets=held),
            usd_per_hour=live.per_hour(stored["gpu"], gigabytes),
            limit_usd=Decimal(str(context.state["approved_usd"])),
        )
    except Exception as error:
        for secret_id in held.values():
            await store.revoke_secret(own_ai, secret_id)
        if not isinstance(error, Rejected):
            raise
        reason = live.CANNOT.get(str(error), str(error))
        await _fail_model(context, model.id, reason)
        raise Skip(reason) from error
    try:
        # Stopped or removed while Nebius was being asked: the machine must not stay.
        await context.save({"model_id": str(model.id), "rental_id": str(rental.id)})
    except Stopped:
        await own_ai.rentals.stop_all(datetime.now(UTC), context.actor, own_ai_ids=[own.id])
        raise
    return model.id


async def _follow(context: Context, model_id: uuid.UUID) -> dict[str, Any]:
    """Reads what the job writes to the bucket until it ends. A restart starts reading again from the start."""
    own_ai, own_id = context.engine.own, _own_id(context)
    files: dict[str, bytes] = {}
    facts: dict[str, Any] = {"model_id": str(model_id), "step": 0, "steps": 0, "loss": []}
    while True:
        context.check_stopped()
        # While a person's "no" is stopping the machine, its end is not this step's to judge.
        if not context.memory.get("halting"):
            await own_ai.rentals.beat(datetime.now(UTC))
            async with context.engine.sessions() as session:
                is_stopped = await _switched_off(context, session)
                rental = await session.scalar(
                    select(Rental).where(Rental.own_model_id == model_id, Rental.kind == "job")
                )
                model = await session.get(OwnModel, model_id)
            if rental is None:
                reason = "The server restarted before the machine was asked for."
                await _fail_model(context, model_id, reason)
                raise Skip(reason)
            try:
                files |= await own_ai.bucket.read_new(model.weights_path, files)
                was_read = True
            except (BotoCoreError, ClientError) as error:
                # Looked at again next time; the rental's own limit bounds how long the job runs.
                logger.warning("The bucket could not be read (%s)", type(error).__name__)
                was_read = False
            lines = [json.loads(files[n]) for n in sorted(files) if n.startswith("progress/")]
            until = utc(rental.stopped_at) if rental.stopped_at else datetime.now(UTC)
            facts |= {
                "state": rental.state,
                "step": lines[-1]["step"] if lines else 0,
                "steps": lines[-1]["steps"] if lines else 0,
                "loss": [[x["step"], x["learn_loss"], x["tune_loss"]] for x in lines],
                "minutes": round((until - utc(rental.started_at)).total_seconds() / 60, 1),
                "spent_usd": float(rental.spent_usd),
            }
            if "done.json" in files:
                return await _finish(context, model_id, files, facts)
            if is_stopped:
                await own_ai.rentals.stop_all(
                    datetime.now(UTC), context.actor, own_ai_ids=[own_id], kind="job"
                )
                async with context.engine.sessions() as session:
                    rental = await session.get(Rental, rental.id)
                if rental.stopped_at:
                    await _fail_model(context, model_id, STOP_SWITCH)
                    raise NeedsYou({"reason": STOP_SWITCH})
            elif "failed.json" in files or (rental.stopped_at and was_read):
                # Only the error's class travels on: its text can quote a row.
                why = (
                    json.loads(files["failed.json"])["reason"].split(":")[0]
                    if "failed.json" in files
                    else rental.error or rental.used.get("stopped_because") or "it ended without a result"
                )
                reason = f"The training job stopped: {why}."
                await _fail_model(context, model_id, reason)
                raise Skip(reason, facts)
            context.progress(facts)
        await asyncio.sleep(own_ai.poll_s)


async def _finish(
    context: Context, model_id: uuid.UUID, files: dict[str, bytes], facts: dict[str, Any]
) -> dict[str, Any]:
    said = {
        when: {
            row["id"]: row["answer"]
            for row in map(json.loads, files[f"answers_{when}.jsonl"].decode().splitlines())
        }
        for when in ("before", "after")
    }
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        tune = (await store.parts_of(session, own)).tune
        model = await session.get(OwnModel, model_id)
        results = {"said": said, "used": json.loads(files.get("used.json", b"{}"))}
        if tune:
            results["tune"] = tune_score(own.kind, tune, said["after"], own.answers)
        model.results = model.results | results | {"spent_usd": facts["spent_usd"]}
        await session.commit()
    return facts | {"state": "done"}


async def pick_best(context: Context) -> dict[str, Any]:
    """Fits the two ways that need no GPU job, and compares all of them on the tune part."""
    own_ai, choices = context.engine.own, _choices(context)
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        parts = await store.parts_of(session, own)
    tune: dict[str, float] = {}
    left_out: dict[str, str] = {}
    fitted_before = context.state.get("models", {})  # a restart runs this step again
    if "simple" in choices.ways and "simple" not in fitted_before:
        learn = parts.learn
        if ids := context.state.get("simple_written"):
            async with context.engine.sessions() as session:
                written = {
                    str(r.id): store.as_row(r)
                    for r in await store.examples_of(session, own)
                    if r.source == "made_up" and r.state == "kept" and r.part == "learn"
                }
            # Use exactly the batch and order tested in this run, including after a restart.
            learn = learn + [written[i] for i in ids]
        async with context.engine.training, own_ai.heavy:
            fitted = await asyncio.to_thread(ways.fit, learn, parts.tune, own.answers)
        said = dict(
            zip((r.id for r in parts.tune), fitted.answer_many([r.question for r in parts.tune]), strict=True)
        )
        async with context.engine.sessions() as session:
            model = await store.new_model(session, own, "simple", {"model": fitted.dump()}, learn)
            if parts.tune:
                tune["simple"] = model.results["tune"] = macro_f1({r.id: r.answer for r in parts.tune}, said)
            await session.commit()
        _keep(context, model)
        await context.save(context.step.facts)
    better, costs = None, []
    wanted = "instructions" in choices.ways and "instructions" not in fitted_before
    if wanted and own_ai.lm.llm.connected:
        try:
            with _paying(context) as costs:
                better = await improve(
                    own_ai.lm, own.kind, own.goal, own.answers, parts.learn, parts.tune, choices.rounds
                )
        except NO_ANSWER as error:
            left_out["instructions"] = str(error)
    if better:
        async with context.engine.sessions() as session:
            recipe = {"prompt": better.prompt}
            model = await store.new_model(session, own, "instructions", recipe, better.shown)
            model.results = model.results | {"tune": better.tune}
            _charge(model, costs)
            await session.commit()
        _keep(context, model)
        await context.save(context.step.facts)
    async with context.engine.sessions() as session:
        for model in await _models(context, session):
            if "tune" in model.results:
                tune[model.way] = model.results["tune"]
    if not context.state.get("models"):
        raise Skip(" ".join(["None of the chosen ways could run.", *left_out.values()]))
    picked = max(tune, key=tune.get) if tune else next(iter(context.state["models"]))
    return {"picked": picked, "tune": tune} | ({"left_out": left_out} if left_out else {})


async def sit_exam(context: Context) -> dict[str, Any]:
    """Every model that has not sat it yet, saved one by one: an exam that was paid for is kept.

    A call that fails is tried once more. Then a trained model, whose answers were paid for, waits for a
    person to have this step run again; another way is left out with its reason."""
    scores, left_out, held = [], {}, None
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        exam = (await store.parts_of(session, own)).exam
        for model in await _models(context, session):
            if "exam" not in model.results:
                for attempt in (1, 2):
                    try:
                        with _paying(context) as costs:
                            # Holds no connection while the models answer.
                            await session.commit()
                            try:
                                await _sit(context, own, model, exam)
                            finally:
                                _charge(model, costs)
                        await session.commit()
                        break
                    except NO_ANSWER as error:
                        if attempt == 1:
                            continue
                        left_out[model.way] = str(error)
                        if model.way == "trained":
                            held = str(error)
                        else:
                            model.status, model.error = "failed", str(error)[:200]
                            _leave_out(context, model.id)
                        await session.commit()
            if "exam" in model.results:
                graded = model.results["exam"]
                keys = ("before", "after", "low", "high", "outcome")
                scores.append({"way": model.way} | {k: graded[k] for k in keys})
    if held:
        raise NeedsYou({"reason": held, "scores": scores})
    if not scores:
        raise Skip(" ".join(["No model sat the exam.", *left_out.values()]))
    return {"scores": scores} | ({"left_out": left_out} if left_out else {})


async def _sit(context: Context, own: OwnAi, model: OwnModel, exam: list[examples.Row]) -> None:
    own_ai = context.engine.own
    if model.way == "simple":
        fitted = ways.load(model.recipe["model"])
        said = await asyncio.to_thread(fitted.answer_many, [r.question for r in exam])
        store.sit(model, own, exam, dict(zip((r.id for r in exam), said, strict=True)), None)
        return
    if model.way == "instructions":
        raw = await own_ai.lm.answers(model.recipe["prompt"], exam, max_tokens(own.kind))
        started = context.state.get("before")
        if started is None and own.kind == "write":
            # A writing score means nothing without the starting answers, so they are asked for again.
            plain = ways.recipe_prompt(own.kind, own.goal, own.answers)
            started = await own_ai.lm.answers(plain, exam, max_tokens(own.kind))
            context.state["before"] = started
    else:
        raw, started = model.results["said"]["after"], model.results["said"]["before"]
        if own.kind == "sort":
            started = {i: ways.read_answer(text, own.answers) for i, text in started.items()}
    if own.kind == "sort":
        after = {r.id: ways.read_answer(raw.get(r.id, ""), own.answers) for r in exam}
        # Without the starting answers there is nothing to call the model better than.
        before = None if started is None else {r.id: started.get(r.id) for r in exam}
        store.sit(model, own, exam, after, before)
        return
    after = {r.id: raw.get(r.id, "") for r in exam}
    before = {r.id: started[r.id] for r in exam}
    votes, right, total = await second_ai.judge(own_ai.lm, own.goal, exam, after, before)
    second = {"votes": votes, "control_right": right, "control_total": total}
    model.results = model.results | {"second_ai": second}
    store.sit(model, own, exam, after, before, votes)


async def referee(context: Context) -> dict[str, Any]:
    reports = []
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        workspace = await context.workspace(session)
        for model in await _models(context, session):
            if "exam" not in model.results:
                continue
            report = await store.referee_model(context.engine.own, own.kind, model)
            if report.outcome == "blocked":
                store.note(session, "own_ai_blocked", context.actor, own, workspace, number=model.number)
            reports.append((model, report))
        await session.commit()
    if not reports:
        raise Skip("No model sat the exam.")
    # The way was chosen on the tune part; choosing by exam score would make the shown score too good.
    picked = context.facts("pick_best").get("picked")
    passed = [r for r in reports if r[1].outcome != "blocked"]
    model, report = max(passed or reports, key=lambda r: (r[0].way == picked, r[0].results.get("tune", -1)))
    context.state["open"] = str(model.id) if passed else None
    return report.model_dump(mode="json")


async def open_to_users(context: Context) -> dict[str, Any]:
    """Always asks. A trained model is opened only once its endpoint answers as it did in training."""
    if not context.state.get("open"):
        raise Skip("No model passed the referee.")
    own_ai, model_id = context.engine.own, uuid.UUID(context.state["open"])
    async with context.engine.sessions() as session:
        own = await _own(context, session)
        model = await session.get(OwnModel, model_id)
        if reason := await live.why_not_open(session, own, model):
            raise Skip(reason)
        is_stopped = await _switched_off(context, session)
    offer = {"model_id": str(model_id), "address": f"/ai/{own.slug}"}
    if is_stopped:
        await live.stop_endpoints(own_ai, context.actor, own.id)
        raise NeedsYou(offer | {"reason": STOP_SWITCH})
    if not context.approved():
        raise NeedsYou(offer)
    replay = {"replayed": 0, "agreed": 0}
    if model.way == "trained":
        await context.save(offer)
        async with context.engine.sessions() as session:
            running = await store.endpoint_of(session, model_id)
        if running is None and context.actor.kind == "system":
            raise NeedsYou(offer)  # after a restart, renting again is a person's decision
        # Nebius takes a while to delete an endpoint, and no second one is rented before it has.
        for _ in range(live.TRIES):
            if await live.stop_other_endpoint(own_ai, context.actor, own.id, model_id):
                break
            context.check_stopped()
            await asyncio.sleep(own_ai.poll_s)
        else:
            raise NeedsYou(offer | {"reason": live.STILL_UP})
        try:
            await live.start_endpoint(own_ai, context.actor, own.id, model_id)
        except Rejected as refused:
            raise Skip(str(refused)) from refused

        async def given_up() -> None:
            context.check_stopped()
            async with context.engine.sessions() as session:
                if not await _switched_off(context, session):
                    return
            await live.stop_endpoints(own_ai, context.actor, own.id)
            raise NeedsYou(offer | {"reason": STOP_SWITCH})

        replay = await live.verify_endpoint(own_ai, context.actor, own.id, model_id, given_up)
    else:
        async with context.engine.sessions() as session:
            own = await _own(context, session)
            model = await session.get(OwnModel, model_id)
            await live.make_live(session, context.actor, own, model, await context.workspace(session))
            await session.commit()
        await live.stop_other_endpoint(own_ai, context.actor, own.id, model_id)
    return offer | replay


async def report(context: Context) -> dict[str, Any]:
    async with context.engine.sessions() as session:
        ids = [model.id for model in await _models(context, session)]
        if rented := context.state.get("rented"):  # also when its job failed and the model was left out
            ids.append(uuid.UUID(rented))
        spent = await session.scalars(select(Rental.spent_usd).where(Rental.own_model_id.in_(ids)))
        total = float(sum(spent, Decimal(0))) + context.state.get("token_usd", 0.0)
    low, high = context.state["estimated"]
    return {
        "ms": sum(step.ms or 0 for step in context.steps),
        "spent_usd": round(total, 6),
        "estimated_low_usd": low,
        "estimated_high_usd": high,
    }


KIND = Kind(
    steps={
        "gather_examples": gather_examples,
        "check_examples": check_examples,
        "set_exam_aside": set_exam_aside,
        "write_examples": write_examples,
        "score_before": score_before,
        "agree_cost": agree_cost,
        "train_on_gpu": train_on_gpu,
        "pick_best": pick_best,
        "sit_exam": sit_exam,
        "referee": referee,
        "open_to_users": open_to_users,
        "report": report,
    },
    permission="train_models",
    resumable=frozenset({"train_on_gpu", "open_to_users"}),
    repeatable=frozenset({"pick_best", "sit_exam", "referee", "open_to_users", "report"}),
    general=False,
)
