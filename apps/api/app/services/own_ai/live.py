"""Open to users (spec 9.8): going live, asking, thumbs, and the sleeping and waking of a trained model."""

import asyncio
import hashlib
import hmac
import math
import secrets
import time
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from pydantic import SecretStr
from sklearn.feature_extraction.text import HashingVectorizer
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import OwnAi, OwnExample, OwnModel, Rental, WorkflowRun, Workspace
from app.schemas.own_ai import Ask, AskOut, OwnAiCard, Thumbs
from app.services.access import Forbidden, Viewer, require
from app.services.idle_businesses import opened
from app.services.nebius_llm import LlmUnavailable, ask_own_model
from app.services.own_ai import examples, store, ways
from app.services.own_ai.hub import licence_use
from app.services.own_ai.instructions import max_tokens
from app.services.own_ai.prices import PRICES
from app.services.own_ai.rentals import LONGEST_UP, EndpointSpec
from app.services.own_ai.store import Own
from app.services.workspaces import Conflict, NotFound, Rejected, get_owned

REPLAYED = 20
RESTARTED = "The server restarted. Press open again."
SAMPLES = 3
SAMPLE_CHARS = 140
# How many looks a starting endpoint gets before it is given up and stopped.
TRIES = 120
ASLEEP = "This AI is asleep. Only its owner can wake it, which takes a few minutes."
# How many fitted `simple` models stay in memory; a stored model never changes.
LOADED = 4
# The sentence for each `CannotRent` word.
CANNOT = {
    "not_connected": "No Nebius project is connected.",
    "no_limit_set": "The owner has not set a GPU spending limit.",
    "sign_in": "Sign in to rent a GPU.",
    "team_not_allowed": "The owner has not allowed this team to rent GPUs.",
    "not_allowed": "Your role may not spend money.",
    "over_limit": "The approved cost does not fit in what is left of the GPU spending limit.",
    "already_running": "Another training job is running.",
}
STILL_UP = "An endpoint of this AI is still running. Stop it, or try again in a minute."


def disk_gb(file_bytes: int) -> int:
    return math.ceil(100 + 4 * file_bytes / 2**30)


def per_hour(gpu: str, gigabytes: int) -> Decimal:
    price = next(g.price.usd for g in PRICES.gpus if g.name == gpu)
    return Decimal(str(round(price + gigabytes * PRICES.disk.usd, 4)))


def endpoint_token(own_ai: Own, model_id: uuid.UUID) -> SecretStr:
    """What only this server sends to a model's endpoint. Worked out again when needed, never stored."""
    key = own_ai.settings.secrets_key.get_secret_value()
    if not key:
        raise Rejected(
            "A trained model cannot be opened on this server yet: its address could not be protected."
        )
    return SecretStr(hmac.new(key.encode(), model_id.bytes, hashlib.sha256).hexdigest())


async def why_not_open(session: AsyncSession, own: OwnAi, model: OwnModel) -> str | None:
    """The licence that keeps this model from users, if one does."""
    if model.recipe.get("licence_use") == "not_for_business":
        return "The model's licence is not for business, so it can be tried but not opened to users."
    for row in await store.examples_of(session, own):
        credit = row.credit
        if not credit or row.state == "removed":
            continue
        if credit["licence"] is None and not credit.get("may_use"):
            return f"{credit['title']} states no licence. Confirm that you may use it before opening."
        if licence_use(credit["licence"]) == "not_for_business":
            return f"The licence of {credit['title']} is not for business."
    return None


async def make_live(
    session: AsyncSession, who: Viewer, own: OwnAi, model: OwnModel, workspace: Workspace
) -> None:
    """Makes this model the one users meet. The caller commits."""
    for other in await store.models_of(session, own):
        if other.status == "live" and other.id != model.id:
            other.status = "past"
    model.status = "live"
    model.went_live_at = datetime.now(UTC)
    own.is_open = True
    store.note(session, "own_ai_opened", who, own, workspace, way=model.way, number=model.number)


async def start_endpoint(own_ai: Own, who: Viewer, own_id: uuid.UUID, model_id: uuid.UUID) -> None:
    """Rents the machine that serves a trained model, unless one already does."""
    async with own_ai.sessions() as session:
        own = await session.get(OwnAi, own_id)
        model = await session.get(OwnModel, model_id)
        if await store.endpoint_of(session, model_id):
            return
        token = await own_ai.hub_token(session, who) if model.recipe.get("is_gated") else None
    access = endpoint_token(own_ai, model_id)
    gpu, gigabytes = model.recipe["gpu"], model.recipe["disk_gb"]
    usd = per_hour(gpu, gigabytes)
    held = {}
    if token and own_ai.rentals.cloud:
        name = f"rowzero-hf-{secrets.token_hex(6)}"
        held["HF_TOKEN"] = await own_ai.rentals.cloud.add_secret(name, "HF_TOKEN", SecretStr(token))
    spec = EndpointSpec(
        gpu=gpu,
        run=model.weights_path,
        disk_gb=gigabytes,
        base=model.base,
        revision=model.recipe["revision"],
        token=access,
        secrets=held,
    )
    try:
        rental = await own_ai.rentals.start(
            datetime.now(UTC),
            who,
            own_ai_id=own.id,
            own_ai_name=own.name,
            own_model_id=model.id,
            machine=spec,
            usd_per_hour=usd,
            limit_usd=(usd * Decimal(LONGEST_UP.total_seconds() / 3600)).quantize(Decimal("0.01")),
        )
    except Exception as error:
        for secret_id in held.values():
            await store.revoke_secret(own_ai, secret_id)
        if isinstance(error, Rejected):
            words = CANNOT | {"already_running": STILL_UP}
            raise Rejected(words.get(str(error), str(error))) from error
        raise
    if rental.state == "failed":
        raise Rejected(f"Nebius did not start the endpoint ({rental.error}).")


async def stop_endpoints(own_ai: Own, who: Viewer, own_id: uuid.UUID) -> None:
    """Asks for the endpoint of this AI to stop. The heartbeat finishes what Nebius has not confirmed yet."""
    await own_ai.rentals.stop_all(datetime.now(UTC), who, own_ai_ids=[own_id], kind="endpoint")


async def stop_other_endpoint(own_ai: Own, who: Viewer, own_id: uuid.UUID, model_id: uuid.UUID) -> bool:
    """An AI has one endpoint: asks for the one that serves another of its models to stop.

    False while there is one whose stop Nebius had not confirmed when this was asked."""
    async with own_ai.sessions() as session:
        other = await session.scalar(
            select(Rental.id)
            .where(
                Rental.own_ai_id == own_id,
                Rental.kind == "endpoint",
                Rental.stopped_at.is_(None),
                Rental.own_model_id != model_id,
            )
            .limit(1)
        )
    if other:
        await stop_endpoints(own_ai, who, own_id)
    return other is None


async def ask_endpoint(own_ai: Own, model: OwnModel, address: str, question: str) -> str:
    """Raises `LlmUnavailable` while the endpoint does not answer."""
    return await ask_own_model(
        address,
        endpoint_token(own_ai, model.id).get_secret_value(),
        own_ai.endpoint_http,
        model.recipe["prompt"],
        question,
        model.recipe["max_new_tokens"],
    )


def needed(kind: str, asked: int) -> int:
    """How many replayed answers must agree: 19 of 20 for sorting, 18 of 20 for writing."""
    return math.ceil(asked * (0.95 if kind == "sort" else 0.9) - 1e-9)


def _agreed(kind: str, answers: list[str], stored: list[str | None], said: list[str]) -> int:
    if kind == "sort":
        return sum(ways.read_answer(now, answers) == was for was, now in zip(stored, said, strict=True))
    hashed = HashingVectorizer(analyzer="char", ngram_range=(3, 5), alternate_sign=False)
    likeness = hashed.transform([s or "" for s in stored]).multiply(hashed.transform(said)).sum(axis=1)
    return int((likeness >= 0.8).sum())


async def recover_openings(own_ai: Own) -> None:
    """At start-up: a check that was opening a model lived in memory only, so its model says to press again.
    A training run that is picked up again checks its own."""
    async with own_ai.sessions() as session:
        training = select(WorkflowRun.own_ai_id).where(
            WorkflowRun.status == "running", WorkflowRun.own_ai_id.is_not(None)
        )
        waiting = await session.scalars(
            select(OwnModel)
            .join(Rental, Rental.own_model_id == OwnModel.id)
            .where(
                Rental.kind == "endpoint",
                Rental.stopped_at.is_(None),
                OwnModel.status == "tested",
                OwnModel.own_ai_id.not_in(training),
            )
        )
        for model in waiting.all():
            if not model.results.get("replayed"):
                model.error = RESTARTED
        await session.commit()


async def verify_endpoint(
    own_ai: Own,
    who: Viewer,
    own_id: uuid.UUID,
    model_id: uuid.UUID,
    check=None,
    *,
    key_hash: str | None = None,
) -> dict[str, int]:
    """Waits for the endpoint, asks it 20 exam questions again, and opens the model if it answers as it did.

    Otherwise the machine is stopped and this raises `Rejected`. `check` may raise to give up.
    """

    def outdated() -> bool:
        return key_hash is not None and own_ai.presses.get(own_id) != key_hash

    for _ in range(TRIES):
        if outdated():
            return {}
        if check:
            await check()
        await own_ai.rentals.beat(datetime.now(UTC))
        async with own_ai.sessions() as session:
            own = await session.get(OwnAi, own_id)
            model = await session.get(OwnModel, model_id)
            rental = await store.endpoint_of(session, model_id)
        if rental is None:
            raise Rejected("The endpoint stopped before the model could be checked.")
        if rental.state == "running" and rental.address:
            rows = sorted(model.exam_answers, key=lambda r: r["id"])[:REPLAYED]
            try:
                said = [await ask_endpoint(own_ai, model, rental.address, r["question"]) for r in rows]
            except LlmUnavailable:
                await asyncio.sleep(own_ai.poll_s)  # still loading
                continue
            stored = [r["after"] for r in rows]
            agreed = _agreed(own.kind, own.answers, stored, said)
            enough = needed(own.kind, len(rows))
            found = {"replayed": len(rows), "agreed": agreed}
            if agreed < enough:
                await stop_endpoints(own_ai, who, own_id)
                raise Rejected(
                    f"The endpoint answered {agreed} of {len(rows)} questions as in training; {enough} are "
                    "needed, so it stays closed."
                )
            async with own_ai.sessions() as session:
                own = await session.get(OwnAi, own_id)
                model = await session.get(OwnModel, model_id)
                workspace = await session.get(Workspace, own.workspace_id)
                if outdated():  # pressed again while this one asked: the newer check opens it
                    return {}
                model.results = model.results | {"replayed": found}
                # Only now: until the model is open the old key goes on working.
                if key_hash:
                    own.access_key_hash = key_hash
                await make_live(session, who, own, model, workspace)
                await session.commit()
            return found
        await asyncio.sleep(own_ai.poll_s)
    await stop_endpoints(own_ai, who, own_id)
    raise Rejected("The endpoint did not become ready in time, so it was stopped.")


async def _verify_in_background(
    own_ai: Own, who: Viewer, own_id: uuid.UUID, model_id: uuid.UUID, key_hash: str
) -> None:
    try:
        await verify_endpoint(own_ai, who, own_id, model_id, key_hash=key_hash)
    except (Rejected, Conflict) as error:
        async with own_ai.sessions() as session:
            model = await session.get(OwnModel, model_id)
            if model:
                model.error = str(error)[:200]
                await session.commit()


async def go_live(own_ai: Own, who: Viewer, own_id: uuid.UUID, model_id: uuid.UUID) -> str:
    """One click. Returns the new access key; only its hash is stored. A refusal leaves the old key working.

    A trained model that has not been checked at its endpoint yet opens once it has been, in the background.
    """
    async with own_ai.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        model = await session.get(OwnModel, model_id)
        if model is None or model.own_ai_id != own.id:
            raise NotFound(f"Nothing has the id {model_id}.")
        require(who, "spend_money" if model.way == "trained" else "train_models")
        if model.status not in ("tested", "live", "past"):
            raise Rejected("Only a tested model that the referee did not block can be opened.")
        report = await store.referee_model(own_ai, own.kind, model)
        if report.outcome == "blocked":
            store.note(session, "own_ai_blocked", who, own, workspace, number=model.number)
            await session.commit()
            raise Rejected("The referee blocked this model: its score does not agree with its answers.")
        if reason := await why_not_open(session, own, model):
            raise Rejected(reason)
    if model.way == "trained":
        await stop_other_endpoint(own_ai, who, own_id, model_id)
        await start_endpoint(own_ai, who, own_id, model_id)
    key = secrets.token_urlsafe(32)
    waits = model.way == "trained" and not model.results.get("replayed")
    async with own_ai.sessions() as session:
        own = await session.get(OwnAi, own_id)
        key_hash = hashlib.sha256(key.encode()).hexdigest()
        model = await session.get(OwnModel, model_id)
        model.error = None
        own_ai.presses[own_id] = key_hash
        if not waits:
            own.access_key_hash = key_hash
            await make_live(session, who, own, model, await session.get(Workspace, own.workspace_id))
        await session.commit()
    if waits:
        task = asyncio.create_task(_verify_in_background(own_ai, who, own_id, model_id, key_hash))
        own_ai.tasks.add(task)
        task.add_done_callback(own_ai.tasks.discard)
    elif model.way != "trained":
        await stop_other_endpoint(own_ai, who, own_id, model_id)
    return key


async def wake(own_ai: Own, who: Viewer, own_id: uuid.UUID) -> None:
    async with own_ai.sessions() as session:
        own, _ = await get_owned(session, OwnAi, own_id, who, change=True)
        require(who, "spend_money")
        live = store.live_of(await store.models_of(session, own))
    if live is None or live.way != "trained" or not own.is_open:
        raise Conflict("Only an open, trained model sleeps and wakes.")
    await start_endpoint(own_ai, who, own_id, live.id)


async def sleep(own_ai: Own, who: Viewer, own_id: uuid.UUID) -> None:
    async with own_ai.sessions() as session:
        await get_owned(session, OwnAi, own_id, who, change=True)
    require(who, "train_models")
    await store.stop_machines(own_ai, who, own_ai_ids=[own_id], kind="endpoint")


# The three addresses of an open AI, which anyone may use.


async def _open(session: AsyncSession, slug: str) -> tuple[OwnAi, OwnModel]:
    own = await session.scalar(select(OwnAi).where(OwnAi.slug == slug, OwnAi.is_open))
    live = None
    if own:
        live = await session.scalar(
            select(OwnModel).where(OwnModel.own_ai_id == own.id, OwnModel.status == "live")
        )
    if live is None:
        raise NotFound(f"No open AI has the address {slug!r}.")
    return own, live


async def _used(own_ai: Own, own: OwnAi) -> None:
    """A business whose open AI people use is not an idle one."""
    await opened(own_ai.sessions, datetime.now(UTC), Workspace.id == own.workspace_id)


async def card(own_ai: Own, slug: str) -> OwnAiCard:
    async with own_ai.sessions() as session:
        own, live = await _open(session, slug)
        exam = live.results["exam"]
        rows = await store.examples_of(session, own)
        shown = OwnAiCard(
            slug=own.slug,
            name=own.name,
            kind=own.kind,
            goal=own.goal,
            answers=own.answers,
            way=live.way,
            base=live.base,
            score=exam["after"],
            low=exam["low"],
            high=exam["high"],
            exam_rows=exam["rows"],
            guess_score=live.results.get("guess_score"),
            learned_by_answer=live.results.get("learned_answers", {}),
            # A person's own examples are private; those of a ready-made AI are public data.
            samples=_samples(rows) if store.is_ready_made(own) else [],
            awake=await store.awake(session, own, live),
            credits=store.credits_of(rows),
        )
    await _used(own_ai, own)
    return shown


def _samples(rows: list[OwnExample]) -> list[str]:
    """The shortest learning questions, each with another answer. Never one of the exam."""
    found: dict[str | None, str] = {}
    for row in sorted(rows, key=lambda r: (len(r.question), r.question)):
        if row.part == "learn" and row.state == "kept" and len(row.question) <= SAMPLE_CHARS:
            found.setdefault(row.answer, row.question)
    return list(found.values())[:SAMPLES]


async def _simple(own_ai: Own, model: OwnModel) -> ways.Simple:
    """Reading a stored model takes long enough to stall the server, so the last few are kept."""
    found = own_ai.loaded.pop(model.id, None)
    if found is None:
        found = await asyncio.to_thread(ways.load, model.recipe["model"])
    own_ai.loaded[model.id] = found
    while len(own_ai.loaded) > LOADED:
        del own_ai.loaded[next(iter(own_ai.loaded))]
    return found


def check_key(own: OwnAi, key: str) -> None:
    if not hmac.compare_digest(hashlib.sha256(key.encode()).hexdigest(), own.access_key_hash or ""):
        raise Forbidden("That access key is not this AI's.")


async def ask(own_ai: Own, slug: str, body: Ask, key: str | None) -> AskOut:
    """Questions are not stored."""
    started = time.perf_counter()
    async with own_ai.sessions() as session:
        own, live = await _open(session, slug)
        if key is not None:
            check_key(own, key)
        rental = await store.endpoint_of(session, live.id) if live.way == "trained" else None
    await _used(own_ai, own)
    chances, clear = None, True
    if live.way == "simple":
        model = await _simple(own_ai, live)
        answer, chances, clear = await asyncio.to_thread(model.answer, body.question)
    else:
        if live.way == "instructions":
            text = await own_ai.lm.ask(live.recipe["prompt"], body.question, max_tokens(own.kind))
        else:
            if rental is None or rental.state != "running" or not rental.address:
                raise Conflict(ASLEEP)
            try:
                text = await ask_endpoint(own_ai, live, rental.address, body.question)
            except LlmUnavailable:
                raise Conflict("The model did not answer. Try again in a moment.") from None
            await own_ai.rentals.touch(datetime.now(UTC), rental.id)
        listed = ways.read_answer(text, own.answers) if own.kind == "sort" else None
        answer = listed or text
        clear = own.kind != "sort" or listed is not None
    async with own_ai.sessions() as session:
        counted = await session.get(OwnAi, own.id)
        counted.asked = OwnAi.asked + 1
        await session.commit()
    ms = (time.perf_counter() - started) * 1000
    return AskOut(answer=answer, is_clear=clear, chances=chances, way=live.way, ms=ms)


async def thumbs(own_ai: Own, who: Viewer, slug: str, body: Thumbs) -> None:
    """A thumbs down keeps the question as a flagged example for the next training.

    A ready-made AI's examples are shown to everyone, so for it the thumb is only counted."""
    async with own_ai.sessions() as session:
        own, _ = await _open(session, slug)
        kept = not body.is_good and not store.is_ready_made(own)
        if body.is_good:
            own.thumbs_up = OwnAi.thumbs_up + 1
        else:
            own.thumbs_down = OwnAi.thumbs_down + 1
        if kept:
            held = await session.scalar(
                select(func.count()).select_from(OwnExample).where(OwnExample.own_ai_id == own.id)
            )
            if held < store.MAX_EXAMPLES:
                row = examples.scrubbed(
                    [examples.Row("", body.question, body.right_answer, "correction")],
                    own_ai.settings.pii_hash_secret.encode(),
                )[0]
                session.add(
                    OwnExample(
                        own_ai_id=own.id,
                        question=row.question,
                        answer=row.answer,
                        source="correction",
                        state="flagged",
                        found=["thumbs_down"],
                    )
                )
        workspace = await session.get(Workspace, own.workspace_id)
        if kept:
            store.note(session, "examples_added", who, own, workspace, source="correction", rows=1)
        await session.commit()
