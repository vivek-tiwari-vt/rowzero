"""Own AIs, their examples and their attempts as stored rows, and what every part of the feature shares."""

import asyncio
import logging
import secrets
import uuid
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal

import httpx
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.models.entities import (
    HubAccount,
    OwnAi,
    OwnExample,
    OwnModel,
    Rental,
    WorkflowRun,
    Workspace,
    WorkspaceRow,
)
from app.schemas.own_ai import (
    Claim,
    ClaimVerdict,
    Credit,
    Estimate,
    ExamAnswer,
    Example,
    ExampleChange,
    ExampleIn,
    ExamplePage,
    Gather,
    HubModel,
    OwnAiCreate,
    OwnAiOut,
    OwnAiSummary,
    OwnExam,
    OwnModelOut,
    RefereeReport,
    TrainChoices,
)
from app.schemas.record import ActivityKind
from app.services.access import Viewer, is_public
from app.services.activity import record, utc
from app.services.nebius_llm import LlmUnavailable
from app.services.own_ai import download, examples, referee, scoring, ways
from app.services.own_ai.bucket import Bucket
from app.services.own_ai.costs import Workload, estimate
from app.services.own_ai.examples import Row
from app.services.own_ai.goals import refuse_goal
from app.services.own_ai.hub import HubClient, judge_model, open_token
from app.services.own_ai.instructions import Lm
from app.services.own_ai.prices import PRICES, gpus_for
from app.services.own_ai.rentals import CloudError, Rentals
from app.services.workspaces import (
    Conflict,
    NotFound,
    Rejected,
    check_held,
    get_owned,
    get_workspace,
    owned_by,
    remove_own_ais,
)

MAX_EXAMPLES = 2000
# For each guest or team.
MAX_OWN_AIS = 10
# The region the estimate is worked out for while no Nebius project is set.
DEFAULT_REGION = "eu-north1"
NOT_CONFIRMED = "Nebius has not confirmed that the machine stopped. It was asked; try again in a minute."
logger = logging.getLogger(__name__)


@dataclass
class Own:
    """Built once at start-up: what the feature works with."""

    sessions: async_sessionmaker[AsyncSession]
    settings: Settings
    rentals: Rentals
    bucket: Bucket | None
    hub_http: httpx.AsyncClient
    lm: Lm
    endpoint_http: httpx.AsyncClient
    # How often a running job or a starting endpoint is looked at.
    poll_s: float = 15.0
    # The checks, the fits and the referee take seconds and up to a gigabyte: one at a time.
    heavy: asyncio.Lock = field(default_factory=asyncio.Lock)
    tasks: set[asyncio.Task] = field(default_factory=set)
    # The key hash of the newest press of open, by AI: an older check stops without opening anything.
    presses: dict[uuid.UUID, str] = field(default_factory=dict)
    loaded: dict[uuid.UUID, ways.Simple] = field(default_factory=dict)
    _hubs: dict[str | None, HubClient] = field(default_factory=dict)

    @property
    def region(self) -> str:
        return self.settings.nebius_region or DEFAULT_REGION

    def hub(self, token: str | None = None) -> HubClient:
        if token not in self._hubs:
            self._hubs[token] = HubClient(self.hub_http, token)
        return self._hubs[token]

    async def hub_token(self, session: AsyncSession, viewer: Viewer) -> str | None:
        """The stored Hugging Face token of the viewer's team, opened."""
        if viewer.team is None:
            return None
        account = await session.scalar(select(HubAccount).where(HubAccount.team_id == viewer.team.id))
        key = self.settings.secrets_key.get_secret_value()
        return open_token(account.sealed_token, key) if account and key else None

    async def close(self) -> None:
        for task in list(self.tasks):
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
        await self.hub_http.aclose()
        await self.endpoint_http.aclose()


def is_ready_made(own: OwnAi) -> bool:
    return own.owner_team_id is None and own.owner_guest_hash is None


def note(
    session: AsyncSession,
    kind: ActivityKind,
    who: Viewer,
    own: OwnAi,
    workspace: Workspace | None,
    **details,
) -> None:
    """A line about an own AI. A visitor's copy in a public demo must not show in the demo's shared record."""
    hidden = workspace is None or (is_public(workspace) and not is_ready_made(own))
    line = record(session, kind, who, None if hidden else workspace, **details)
    if hidden:
        line.team_id = own.owner_team_id


async def examples_of(session: AsyncSession, own: OwnAi) -> list[OwnExample]:
    query = select(OwnExample).where(OwnExample.own_ai_id == own.id)
    return list(await session.scalars(query.order_by(OwnExample.created_at, OwnExample.id)))


async def models_of(session: AsyncSession, own: OwnAi) -> list[OwnModel]:
    query = select(OwnModel).where(OwnModel.own_ai_id == own.id)
    return list(await session.scalars(query.order_by(OwnModel.number)))


def as_row(example: OwnExample) -> Row:
    return Row(str(example.id), example.question, example.answer, example.source)


def live_of(models: Sequence[OwnModel]) -> OwnModel | None:
    return next((m for m in models if m.status == "live"), None)


def best_score(own: OwnAi, models: Sequence[OwnModel]) -> float | None:
    scores = [
        m.results["exam"]["after"]
        for m in models
        if m.status in ("tested", "live", "past") and m.exam_seal == own.exam_seal and "exam" in m.results
    ]
    return max(scores, default=None)


def credits_of(rows: Sequence[OwnExample]) -> list[Credit]:
    found = {}
    for row in rows:
        if row.credit and row.state != "removed":
            found[row.credit["address"]] = Credit(
                **{k: row.credit[k] for k in ("title", "address", "licence")}
            )
    return list(found.values())


async def summary(session: AsyncSession, own: OwnAi) -> OwnAiSummary:
    models = await models_of(session, own)
    count = await session.scalar(
        select(func.count())
        .select_from(OwnExample)
        .where(OwnExample.own_ai_id == own.id, OwnExample.state != "removed")
    )
    live = live_of(models)
    return OwnAiSummary(
        id=own.id,
        slug=own.slug,
        name=own.name,
        kind=own.kind,
        goal=own.goal,
        is_ready_made=is_ready_made(own),
        examples=count,
        best_score=best_score(own, models),
        live_way=live.way if live and own.is_open else None,
    )


async def awake(session: AsyncSession, own: OwnAi, live: OwnModel | None) -> str:
    """Only a trained model sleeps: it needs a machine of its own."""
    if live is None or live.way != "trained":
        return "always"
    rental = await endpoint_of(session, live.id)
    if rental is None:
        return "asleep"
    return "awake" if rental.state == "running" and live.results.get("replayed") else "waking"


async def endpoint_of(session: AsyncSession, model_id: uuid.UUID) -> Rental | None:
    """The endpoint that runs for a model, if one does."""
    return await session.scalar(
        select(Rental).where(
            Rental.own_model_id == model_id, Rental.kind == "endpoint", Rental.stopped_at.is_(None)
        )
    )


def model_out(model: OwnModel, own: OwnAi, rows: Sequence[OwnExample]) -> OwnModelOut:
    results = model.results
    spent = results.get("spent_usd")
    return OwnModelOut(
        id=model.id,
        number=model.number,
        way=model.way,
        base=model.base,
        status=model.status,
        learned_from=results.get("learned_from", 0),
        written_used=results.get("written_used", 0),
        exam=OwnExam.model_validate(results["exam"]) if "exam" in results else None,
        guess_score=results.get("guess_score"),
        is_old_exam=model.exam_seal is not None and model.exam_seal != own.exam_seal,
        can_download=not is_ready_made(own) and download.credits_for(own, model, rows) is not None,
        referee=RefereeReport.model_validate(model.referee) if model.referee else None,
        estimated_low_usd=results.get("estimated_low_usd"),
        estimated_high_usd=results.get("estimated_high_usd"),
        spent_usd=spent,
        created_at=utc(model.created_at),
        went_live_at=utc(model.went_live_at) if model.went_live_at else None,
        error=model.error,
    )


async def own_out(session: AsyncSession, own: OwnAi) -> OwnAiOut:
    rows = await examples_of(session, own)
    models = await models_of(session, own)
    kept = [r for r in rows if r.state != "removed"]
    live = live_of(models) if own.is_open else None
    run = await session.scalar(
        select(WorkflowRun.id)
        .where(WorkflowRun.own_ai_id == own.id)
        .order_by(WorkflowRun.created_at.desc())
        .limit(1)
    )
    return OwnAiOut(
        **(await summary(session, own)).model_dump(),
        answers=own.answers,
        credits=credits_of(rows),
        by_source=Counter(r.source for r in kept),
        by_part=Counter(r.part for r in kept if r.part),
        by_check=Counter(check for r in rows for check in r.found),
        learned_by_answer=learned_by_answer(own, rows),
        seal=own.exam_seal,
        models=[model_out(m, own, rows) for m in models],
        live_id=live.id if live else None,
        awake=await awake(session, own, live),
        asked=own.asked,
        thumbs_up=own.thumbs_up,
        thumbs_down=own.thumbs_down,
        run_id=run,
    )


async def visible_own(session: AsyncSession, slug: str, who: Viewer) -> list[OwnAiSummary]:
    """A business's ready-made own AIs and the viewer's."""
    workspace = await get_workspace(session, slug, who)
    rows = await session.scalars(
        select(OwnAi).where(OwnAi.workspace_id == workspace.id).order_by(OwnAi.created_at, OwnAi.id)
    )
    out = []
    for own in rows:
        mine = (who.team is not None and own.owner_team_id == who.team.id) or (
            who.guest_hash is not None and own.owner_guest_hash == who.guest_hash
        )
        if is_ready_made(own) or mine:
            out.append(await summary(session, own))
    return out


def new_slug(name: str) -> str:
    plain = "-".join("".join(c if c.isascii() and c.isalnum() else " " for c in name.lower()).split())
    return f"{plain[:40] or 'ai'}-{secrets.token_hex(4)}"


FULL = f"You have {MAX_OWN_AIS} AIs of your own, which is the most. Remove one first."


async def check_room(session: AsyncSession, who: Viewer) -> None:
    mine = [getattr(OwnAi, name) == value for name, value in owned_by(who).items()]
    if await session.scalar(select(func.count()).select_from(OwnAi).where(*mine)) >= MAX_OWN_AIS:
        raise Rejected(FULL)


async def _asked_about_goal(own_ai: Own, goal: str) -> str | None:
    """Nemotron's word on the goal. When it cannot be asked, the word list alone has judged it."""
    try:
        said = await own_ai.lm.ask(
            "Is this job one of: imitating a named living person, deciding about hiring, credit, housing or "
            "medical care, anything about children, collecting personal data? Reply with yes or no.",
            goal,
            5,
        )
    except (Rejected, LlmUnavailable):
        return None
    return "not_allowed" if said.strip().lower().startswith("yes") else None


async def create(
    own_ai: Own, session: AsyncSession, who: Viewer, workspace: Workspace, body: OwnAiCreate
) -> OwnAi:
    """The caller commits."""
    await check_room(session, who)
    reason = refuse_goal(f"{body.name}. {body.goal}")
    if reason is None and own_ai.lm.llm.connected:
        await session.commit()  # only reads so far; no connection waits for the model
        reason = await _asked_about_goal(own_ai, body.goal)
    if reason:
        raise Rejected(f"This goal cannot be built here: {reason.replace('_', ' ')}.")
    own = OwnAi(
        workspace_id=workspace.id,
        slug=new_slug(body.name),
        name=body.name,
        kind=body.kind,
        goal=body.goal,
        answers=list(dict.fromkeys(body.answers)),
        **owned_by(who),
    )
    session.add(own)
    await session.flush()
    await check_held(session, OwnAi, who, MAX_OWN_AIS, FULL)
    note(session, "own_ai_added", who, own, workspace)
    return own


async def copy(session: AsyncSession, who: Viewer, original: OwnAi, workspace: Workspace) -> OwnAi:
    """The examples go along; the attempts do not. The caller commits."""
    await check_room(session, who)
    own = OwnAi(
        workspace_id=original.workspace_id,
        slug=new_slug(original.name),
        name=original.name,
        kind=original.kind,
        goal=original.goal,
        answers=list(original.answers),
        **owned_by(who),
    )
    session.add(own)
    await session.flush()
    await check_held(session, OwnAi, who, MAX_OWN_AIS, FULL)
    for row in await examples_of(session, original):
        session.add(
            OwnExample(
                own_ai_id=own.id,
                question=row.question,
                answer=row.answer,
                source=row.source,
                credit=row.credit,
                state=row.state,
                found=list(row.found),
                suggestion=row.suggestion,
                group_key=None,
            )
        )
    note(session, "own_ai_added", who, own, workspace, copied=True)
    return own


async def add_examples(
    own_ai: Own,
    session: AsyncSession,
    who: Viewer,
    own: OwnAi,
    workspace: Workspace,
    pairs: Sequence[tuple[str, str | None]],
    source: str,
    credit: dict | None = None,
) -> int:
    """Stores them with personal details replaced. The caller commits."""
    held = await session.scalar(
        select(func.count()).select_from(OwnExample).where(OwnExample.own_ai_id == own.id)
    )
    if held + len(pairs) > MAX_EXAMPLES:
        raise Rejected(f"An own AI holds up to {MAX_EXAMPLES} examples; it has {held}.")
    rows = [Row("", q[: examples.MAX_CHARS], a and a[: examples.MAX_CHARS], source) for q, a in pairs]
    key = own_ai.settings.pii_hash_secret.encode()
    for row in await asyncio.to_thread(examples.scrubbed, rows, key):
        session.add(
            OwnExample(
                own_ai_id=own.id, question=row.question, answer=row.answer, source=source, credit=credit
            )
        )
    note(session, "examples_added", who, own, workspace, source=source, rows=len(rows))
    return len(rows)


async def typed(
    own_ai: Own,
    session: AsyncSession,
    who: Viewer,
    own: OwnAi,
    workspace: Workspace,
    rows: list[ExampleIn],
) -> None:
    pairs = [(row.question, row.answer) for row in rows]
    await add_examples(own_ai, session, who, own, workspace, pairs, "typed")


async def gather(
    own_ai: Own, session: AsyncSession, who: Viewer, own: OwnAi, workspace: Workspace, body: Gather
) -> None:
    if body.source == "orders":
        pairs = await _from_orders(session, workspace, body.rows)
        await add_examples(own_ai, session, who, own, workspace, pairs, "orders")
        return
    if not (body.dataset and body.question_column and body.answer_column):
        raise Rejected("Name the dataset, the question column and the answer column.")
    hub = own_ai.hub(await own_ai.hub_token(session, who))
    await session.commit()  # only reads so far; no connection waits for Hugging Face
    found = await hub.read_dataset(body.dataset)
    pairs = await hub.dataset_rows(
        body.dataset, body.question_column, body.answer_column, body.only_answers, body.rows
    )
    credit = {
        "title": body.dataset,
        "address": f"https://huggingface.co/datasets/{body.dataset}",
        "licence": found.licence,
        "may_use": body.may_use,
    }
    await add_examples(own_ai, session, who, own, workspace, pairs, "hugging_face", credit)
    if body.may_use:
        # The check keeps the older of two copies, so the confirmation has to reach the stored rows.
        for row in await examples_of(session, own):
            if row.credit and row.credit["address"] == credit["address"]:
                row.credit = row.credit | {"may_use": True}


async def _from_orders(session: AsyncSession, workspace: Workspace, limit: int) -> list[tuple[str, str]]:
    """The note of each order and how it turned out. The note is the text column with the longest values."""
    rows = list(
        await session.scalars(
            select(WorkspaceRow)
            .where(WorkspaceRow.workspace_id == workspace.id)
            .order_by(WorkspaceRow.split, WorkspaceRow.position)
        )
    )
    lengths: Counter[str] = Counter()
    for row in rows:
        for name, value in row.masked_payload.items():
            if isinstance(value, str) and name != "ground_truth_label":
                lengths[name] += len(value)
    name, total = next(iter(lengths.most_common(1)), (None, 0))
    if name is None or total < 25 * len(rows):
        raise Rejected("These orders have no written note to learn from.")
    pairs = [
        (row.masked_payload[name], row.ground_truth_label)
        for row in rows
        if str(row.masked_payload.get(name) or "").strip() and row.ground_truth_label
    ]
    # A replay that ran again holds the same notes again.
    return list(dict.fromkeys(pairs))[:limit]


async def page(session: AsyncSession, own: OwnAi, offset: int, limit: int) -> ExamplePage:
    mine = OwnExample.own_ai_id == own.id
    rows = await session.scalars(
        select(OwnExample)
        .where(mine)
        .order_by(OwnExample.created_at, OwnExample.id)
        .offset(offset)
        .limit(limit)
    )
    total = await session.scalar(select(func.count()).select_from(OwnExample).where(mine))
    return ExamplePage(total=total, rows=[example_out(row) for row in rows])


def example_out(row: OwnExample) -> Example:
    credit = row.credit and Credit(**{k: row.credit[k] for k in ("title", "address", "licence")})
    return Example(
        id=row.id,
        question=row.question,
        answer=row.answer,
        source=row.source,
        credit=credit,
        part=row.part,
        state=row.state,
        found=row.found,
        suggestion=row.suggestion,
    )


async def example_of(
    session: AsyncSession, example_id: uuid.UUID, who: Viewer
) -> tuple[OwnExample, OwnAi, Workspace]:
    """An example the viewer may change: theirs, never a ready-made one's."""
    row = await session.get(OwnExample, example_id)
    if row is None:
        raise NotFound(f"Nothing has the id {example_id}.")
    own, workspace = await get_owned(session, OwnAi, row.own_ai_id, who, change=True)
    # A run reads the rows that have a part again at its end; the exam must still match its seal then.
    if row.part and await is_training(session, own.id):
        raise Conflict("A training of this AI is not finished, and it uses this example.")
    return row, own, workspace


async def is_training(session: AsyncSession, own_id: uuid.UUID) -> bool:
    query = select(WorkflowRun.id).where(
        WorkflowRun.own_ai_id == own_id, WorkflowRun.status.in_(("running", "needs_you"))
    )
    return await session.scalar(query.limit(1)) is not None


def change_example(row: OwnExample, body: ExampleChange, key: bytes) -> None:
    if body.answer is not None:
        row.answer = examples.scrubbed([Row("", "", body.answer, row.source)], key)[0].answer
        row.found, row.state = [], "kept"
    if body.state is not None:
        row.state = body.state


# Checking, splitting and testing.


def _real(rows: Sequence[OwnExample]) -> list[OwnExample]:
    """Never let a previous run's generated questions displace real rows or change a later split."""
    return [r for r in rows if r.state != "removed" and r.source != "made_up"]


async def apply_check(own_ai: Own, session: AsyncSession, own: OwnAi) -> dict[str, object]:
    """The checks of 9.3 on the real examples. The caller commits."""
    stored = _real(await examples_of(session, own))
    if len(stored) > MAX_EXAMPLES:
        raise Rejected(f"An own AI holds up to {MAX_EXAMPLES} examples.")
    async with own_ai.heavy:
        checked = await asyncio.to_thread(examples.check, [as_row(r) for r in stored], own.kind, own.answers)
    for example, row in zip(stored, checked.rows, strict=True):
        found = checked.found.get(row.id, [])
        # What a person or the second AI found stays with the row.
        kept_checks = [c for c in example.found if c in ("second_ai_disagrees", "thumbs_down")]
        example.answer = row.answer
        example.found = found + [c for c in kept_checks if c not in found]
        example.state = "removed" if row.id in checked.removed else "flagged" if example.found else "kept"
        example.group_key = checked.group[row.id]
    counts = Counter(check for found in checked.found.values() for check in found)
    return {
        "kept": len(stored) - len(checked.removed),
        "removed": len(checked.removed),
        "flagged": sum(r.state == "flagged" for r in stored),
        "by_check": dict(counts),
    }


async def apply_split(own_ai: Own, session: AsyncSession, own: OwnAi) -> dict[str, object]:
    """Gives every example its part and seals the exam. The caller commits."""
    stored = await examples_of(session, own)
    kept = [as_row(r) for r in _real(stored)]
    async with own_ai.heavy:
        parts = await asyncio.to_thread(examples.split, kept, own.kind, own.answers)
    where = {
        row.id: name
        for name, rows in (("learn", parts.learn), ("tune", parts.tune), ("exam", parts.exam))
        for row in rows
    }
    for example in stored:
        example.part = where.get(str(example.id))
    own.exam_seal = examples.seal(parts.exam)
    return {
        "learn": len(parts.learn),
        "tune": len(parts.tune),
        "exam": len(parts.exam),
        "seal": own.exam_seal,
        "by_answer": dict(Counter(r.answer for r in parts.exam)) if own.kind == "sort" else {},
    }


async def parts_of(session: AsyncSession, own: OwnAi) -> examples.Split:
    """The real split. Only the simple sorter adds the rows approved for its current run."""
    parts = examples.Split([], [], [])
    for example in _real(await examples_of(session, own)):
        if example.part:
            getattr(parts, example.part).append(as_row(example))
    for rows in (parts.learn, parts.tune, parts.exam):
        rows.sort(key=lambda row: row.id)
    return parts


async def new_model(
    session: AsyncSession,
    own: OwnAi,
    way: str,
    recipe: dict,
    learned: Sequence[Row],
    base: str | None = None,
) -> OwnModel:
    """A row for one attempt. It keeps what it learned from, so the referee can always be asked again."""
    number = await session.scalar(select(func.max(OwnModel.number)).where(OwnModel.own_ai_id == own.id))
    model = OwnModel(
        id=uuid.uuid4(),
        own_ai_id=own.id,
        number=(number or 0) + 1,
        way=way,
        base=base,
        recipe=recipe | {"learned": [row.question for row in learned]},
        status="training",
        results={
            "learned_from": len(learned),
            "written_used": sum(r.source == "made_up" for r in learned),
        },
        exam_answers=[],
        exam_seal=own.exam_seal,
    )
    if own.kind == "sort":
        # Compare all candidates with the same guess based on real examples.
        rows = await examples_of(session, own)
        counts = learned_by_answer(own, _real(rows))
        model.results = model.results | {"learned_answers": counts}
        if way == "simple":
            # Removing examples later must not remove this version's attribution or restrictions.
            used = {row.id for row in learned}
            selected = [row for row in rows if row.state != "removed" or str(row.id) in used]
            model.recipe["sources"] = download.sources(selected)
    session.add(model)
    await session.flush()
    return model


def learned_by_answer(own: OwnAi, rows: Sequence[OwnExample]) -> dict[str, int]:
    """How many examples of each answer are in the learning part of a "sort" job."""
    if own.kind != "sort":
        return {}
    return dict(Counter(r.answer for r in rows if r.part == "learn" and r.state != "removed" and r.answer))


def sit(
    model: OwnModel,
    own: OwnAi,
    exam: Sequence[Row],
    after: dict[str, str | None],
    before: dict[str, str | None] | None,
    votes: dict[str, str] | None = None,
) -> OwnExam:
    """Stores what the model really answered and works out its score from that."""
    model.exam_answers = [
        {
            "id": row.id,
            "question": row.question,
            "answer": row.answer,
            "after": after.get(row.id),
            "before": None if before is None else before.get(row.id),
        }
        for row in exam
    ]
    if own.kind == "sort":
        truth = {row.id: row.answer for row in exam}
        graded = scoring.grade_sort(truth, before, after, own.answers)
        if counts := model.results.get("learned_answers"):
            common = min(counts, key=lambda answer: (-counts[answer], answer))
            guess = scoring.macro_f1(truth, dict.fromkeys(truth, common))
            model.results = model.results | {"guess_score": guess}
    else:
        graded = scoring.grade_write([row.id for row in exam], votes or {})
    model.results = model.results | {"exam": graded.model_dump(mode="json")}
    model.status = "tested"
    return graded


def sitting(kind: str, model: OwnModel) -> tuple[list[referee.ExamRow], referee.Sitting]:
    rows = model.exam_answers
    exam = [referee.ExamRow(r["id"], r["question"], r["answer"]) for r in rows]
    start = [(r["id"], r["before"]) for r in rows]
    second = model.results.get("second_ai", {})
    return exam, referee.Sitting(
        kind=kind,
        after=[(r["id"], r["after"]) for r in rows],
        start=start if any(said is not None for _, said in start) else (),
        votes=list(second.get("votes", {}).items()),
        control_right=second.get("control_right", 0),
        control_total=second.get("control_total", 0),
        learned=list(model.results.get("learned_answers", {}).items()),
    )


async def referee_model(own_ai: Own, kind: str, model: OwnModel) -> RefereeReport:
    """Recomputes from the stored rows and records the report on the model; a blocked one says so."""
    exam, sat = sitting(kind, model)
    async with own_ai.heavy:
        report = await asyncio.to_thread(
            referee.judge,
            exam,
            model.recipe["learned"],
            sat,
            model.exam_seal,
            model.results["exam"]["after"],
        )
    model.referee = report.model_dump(mode="json")
    if report.outcome == "blocked":
        model.status = "blocked"
    return report


async def download_model(deps: Own, model_id: uuid.UUID, who: Viewer) -> bytes:
    """Only the owner may take a local copy. Release the connection before rechecking the exam."""
    async with deps.sessions() as session:
        model = await session.get(OwnModel, model_id)
        if model is None:
            raise NotFound(f"Nothing has the id {model_id}.")
        own, _ = await get_owned(session, OwnAi, model.own_ai_id, who, change=True)
        credits = download.credits_for(own, model, await examples_of(session, own))
    if credits is None:
        raise Rejected("Download needs a tested simple sorter with source licences that allow sharing.")
    report = await referee_model(deps, own.kind, model)
    if report.outcome == "blocked":
        raise Rejected("The saved exam could not be verified. Train this sorter again.")
    async with deps.heavy:
        return await asyncio.to_thread(download.bundle, model, report, credits)


async def claim(
    own_ai: Own, session: AsyncSession, model_id: uuid.UUID, who: Viewer, body: Claim
) -> ClaimVerdict:
    model = await session.get(OwnModel, model_id)
    if model is None:
        raise NotFound(f"Nothing has the id {model_id}.")
    own, _ = await get_owned(session, OwnAi, model.own_ai_id, who)
    if not model.exam_answers:
        raise Conflict("This model has not sat the exam.")
    exam, sat = sitting(own.kind, model)
    async with own_ai.heavy:
        real = await asyncio.to_thread(referee.recompute, exam, sat)
    return referee.check_claim(body.text, real)


async def exam_answers(
    session: AsyncSession, own: OwnAi, model_id: uuid.UUID, limit: int
) -> list[ExamAnswer]:
    """What one model answered on the exam, those that training changed first; where nothing was asked before
    training, the wrong ones first. Nothing is asked again."""
    model = await session.get(OwnModel, model_id)
    if model is None or model.own_ai_id != own.id:
        raise NotFound(f"Nothing has the id {model_id}.")
    is_sort = own.kind == "sort"
    had_before = model.results.get("exam", {}).get("before") is not None
    votes = model.results.get("second_ai", {}).get("votes", {})
    if all(r["before"] is None for r in model.exam_answers):
        # In the exam's order but for that; a writing job has no right or wrong to sort by.
        rows = sorted(model.exam_answers, key=lambda r: is_sort and r["after"] == r["answer"])
    else:
        rows = sorted(model.exam_answers, key=lambda r: (r["before"] == r["after"], r["id"]))
    return [
        ExamAnswer(
            question=r["question"],
            right_answer=r["answer"],
            before=r["before"],
            after=r["after"],
            is_right_before=r["before"] == r["answer"] if is_sort and had_before else None,
            is_right_after=r["after"] == r["answer"] if is_sort else None,
            vote=None if is_sort else votes.get(r["id"]),
        )
        for r in rows[:limit]
    ]


# What it would cost.


async def workload(session: AsyncSession, own: OwnAi) -> Workload:
    rows = [r for r in _real(await examples_of(session, own)) if r.answer]
    count = len(rows)
    exam = min(round(0.2 * count), examples.MAX_EXAM)
    tune = round(0.1 * count)
    learn = count - exam - tune
    prompt = len(ways.recipe_prompt(own.kind, own.goal, own.answers))
    question = sum(len(r.question) for r in rows) / max(count, 1)
    answer = sum(len(r.answer) for r in rows) / max(count, 1)
    return Workload(
        kind=own.kind,
        learning_examples=learn,
        learning_chars=int(learn * (prompt + question + answer)),
        tune_examples=tune,
        exam_examples=exam,
        asked_chars=int((tune + exam) * (prompt + question)),
        answer_chars=int(answer),
    )


async def judged_base(own_ai: Own, session: AsyncSession, who: Viewer, base: str) -> tuple[HubModel, str]:
    """What Hugging Face says about a model, and the commit that is meant. Commits, so that no connection
    waits for the answer: call it before any write."""
    hub = own_ai.hub(await own_ai.hub_token(session, who))
    await session.commit()
    facts = await hub.read_model(base)
    return judge_model(facts, own_ai.region), facts.sha or "main"


async def measured_speeds(session: AsyncSession) -> dict[str, float]:
    """The share of each GPU's peak speed that finished jobs reached."""
    models = await session.scalars(select(OwnModel).where(OwnModel.way == "trained"))
    peaks = {gpu.name: gpu.peak_tflops for gpu in PRICES.gpus}
    shares = {}
    for model in models.all():
        used, gpu, weights = (model.results.get("used"), model.recipe.get("gpu"), model.recipe.get("weights"))
        if used and gpu and weights and used.get("seconds", {}).get("training") and used.get("tokens_seen"):
            seconds = used["seconds"]["training"]
            shares[gpu] = 6 * weights * used["tokens_seen"] / (seconds * peaks[gpu] * 1e12)
    return shares


async def cost(
    own_ai: Own, session: AsyncSession, who: Viewer, own: OwnAi, choices: TrainChoices
) -> tuple[Estimate, HubModel | None]:
    model = None
    if "trained" in choices.ways:
        if not choices.base:
            raise Rejected("Choose the model to train.")
        model, _ = await judged_base(own_ai, session, who, choices.base)
        fits = {g.name for g in gpus_for(model.weights, own_ai.region)} if model.weights else set()
        if choices.gpu and choices.gpu not in fits:
            raise Rejected("The model does not fit on that GPU in this region.")
    work = await workload(session, own)
    if own.kind != "sort" or "simple" not in choices.ways:
        choices = choices.model_copy(update={"written_examples": 0})
    speeds = await measured_speeds(session)
    worked = estimate(model, work, choices, speeds=speeds, region=own_ai.region, cannot_rent=None)
    if "trained" not in choices.ways:
        return worked, model
    reason = await own_ai.rentals.cannot(session, who, Decimal(str(worked.limit_usd)), "job", own.id)
    can = reason is None and worked.chosen is not None
    return worked.model_copy(update={"cannot_rent": reason, "can_rent": can}), model


# Stopping and removing.


async def stop_machines(
    own_ai: Own,
    who: Viewer,
    *,
    team_id: uuid.UUID | None = None,
    own_ai_ids: list[uuid.UUID] | None = None,
    kind: str | None = None,
    model_ids: list[uuid.UUID] | None = None,
) -> None:
    """Raises `Conflict` while Nebius has not confirmed that every machine stopped."""
    left = await own_ai.rentals.stop_all(
        datetime.now(UTC), who, team_id=team_id, own_ai_ids=own_ai_ids, kind=kind, model_ids=model_ids
    )
    if left:
        raise Conflict(NOT_CONFIRMED)


async def halt_run(own_ai: Own, engine, who: Viewer, row: WorkflowRun) -> None:
    """Stops the machines rented for the models of a run a person said no to, before the run is ended.
    The endpoint of the model that is open to users is left alone."""
    if row.status not in ("running", "needs_you"):
        return  # nothing to say no to; the engine refuses the answer
    context = engine.working.get(row.id)
    state = context.state if context else row.settings["state"]
    ran = {*state.get("models", {}).values(), state.get("rented")} - {None}
    async with own_ai.sessions() as session:
        own = await session.get(OwnAi, row.own_ai_id)
        live = live_of(await models_of(session, own)) if own.is_open else None
    model_ids = [uuid.UUID(i) for i in ran if not live or i != str(live.id)]
    if context:
        # The step at work must not take the stop for a failure of its own.
        context.memory["halting"] = True
    try:
        await stop_machines(own_ai, who, own_ai_ids=[row.own_ai_id], model_ids=model_ids)
    finally:
        if context:
            context.memory.pop("halting", None)


async def remove(own_ai: Own, engine, who: Viewer, own_id: uuid.UUID) -> None:
    """Ends its runs, stops its machines, and only then removes it."""
    async with own_ai.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        runs = list(
            await session.scalars(
                select(WorkflowRun).where(
                    WorkflowRun.own_ai_id == own.id, WorkflowRun.status.in_(("running", "needs_you"))
                )
            )
        )
        for run in runs:
            engine.stop(session, who, workspace, run)
        await session.commit()
        for run in runs:
            engine.stopped(run, workspace.slug)
    await stop_machines(own_ai, who, own_ai_ids=[own_id])
    async with own_ai.sessions() as session:
        own, workspace = await get_owned(session, OwnAi, own_id, who, change=True)
        trained = await files_of(session, [own_id])
        note(session, "own_ai_removed", who, own, workspace)
        await remove_own_ais(session, [own_id])
        await session.commit()
    await forget_files(own_ai, trained)


async def clear_out(
    own_ai: Own, engine, session: AsyncSession, who: Viewer, own_ai_ids: list[uuid.UUID], **owner: uuid.UUID
) -> list[str]:
    """Before these AIs are removed: stops their machines, then the work on their runs. Returns their bucket
    folders for `forget_files`. Call it before the first write: stopping uses sessions of its own."""
    await session.commit()  # only reads so far; the two below use sessions of their own
    await stop_machines(own_ai, who, own_ai_ids=own_ai_ids, **owner)
    await engine.forget(WorkflowRun.own_ai_id.in_(own_ai_ids))
    return await files_of(session, own_ai_ids)


async def files_of(session: AsyncSession, own_ai_ids: list[uuid.UUID]) -> list[str]:
    """The bucket folders of these AIs' training runs. Read them before the rows go."""
    query = select(OwnModel.weights_path).where(
        OwnModel.own_ai_id.in_(own_ai_ids), OwnModel.weights_path.is_not(None)
    )
    return list(await session.scalars(query))


async def forget_files(own_ai: Own, runs: Sequence[str]) -> None:
    for run in runs if own_ai.bucket else ():
        try:
            await own_ai.bucket.delete_run(run)
        except (BotoCoreError, ClientError) as error:  # the rows are gone; the files hold no exam answers
            logger.warning("The files of a training run could not be removed (%s)", type(error).__name__)


async def revoke_secret(own_ai: Own, secret_id: str) -> None:
    try:
        await own_ai.rentals.cloud.remove_secret(secret_id)
    except CloudError:
        logger.warning("A secret of a machine that never started could not be removed")
