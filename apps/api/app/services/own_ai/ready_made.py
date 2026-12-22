"""The two ready-made projects of the demo seed (spec 9.3): real text from Hugging Face, left out without it."""

import asyncio
import logging

from sqlalchemy import select

from app.models.entities import OwnAi, Workspace
from app.services.access import SYSTEM
from app.services.nebius_llm import LlmUnavailable
from app.services.own_ai import live, second_ai, store, ways
from app.services.own_ai.instructions import improve, max_tokens
from app.services.own_ai.store import Own
from app.services.workspaces import NotFound, Rejected

logger = logging.getLogger(__name__)
ROUNDS = 3

PROJECTS = (
    {
        "business": "fintech_checkout",
        "slug": "sort-customer-messages",
        "name": "Sort customer messages",
        "kind": "sort",
        "goal": "Sort a customer's message to a payments company into one of these topics.",
        "answers": [
            "card payment fee charged",
            "direct debit payment not recognised",
            "balance not updated after cheque or cash deposit",
            "wrong amount of cash received",
            "cash withdrawal charge",
            "transaction charged twice",
        ],
        "dataset": "PolyAI/banking77",
        "columns": ("text", "label"),
        "licence": "cc-by-4.0",
        "rows": 1000,
    },
    {
        "business": "saas_churn_guard",
        "slug": "answer-in-our-tone",
        "name": "Answer customers in our tone",
        "kind": "write",
        "goal": "Answer a customer's message politely and helpfully, in our tone.",
        "answers": [],
        "dataset": "bitext/Bitext-customer-support-llm-chatbot-training-dataset",
        "columns": ("instruction", "response"),
        "licence": "cdla-sharing-1.0",
        "rows": 300,
    },
)


async def seed(own_ai: Own) -> None:
    for project in PROJECTS:
        try:
            await _bring(own_ai, project)
        except (NotFound, Rejected) as error:
            logger.warning("The ready-made project %s is left out: %s", project["slug"], error)


async def _bring(own_ai: Own, project: dict) -> None:
    async with own_ai.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == project["business"]))
        there = await session.scalar(select(OwnAi).where(OwnAi.slug == project["slug"]))
        if there:
            # Seeded without a key, or the calls failed: it is tried again.
            if there.kind == "write" and not await store.models_of(session, there):
                _open_later(own_ai, there.id)
            return
        if workspace is None:
            logger.warning("The ready-made project %s is left out: no such demo business.", project["slug"])
            return
        answers = project["answers"]
        pairs = await own_ai.hub().dataset_rows(
            project["dataset"], *project["columns"], answers, project["rows"]
        )
        own = OwnAi(
            workspace_id=workspace.id,
            **{name: project[name] for name in ("slug", "name", "kind", "goal", "answers")},
        )
        session.add(own)
        await session.flush()
        credit = {
            "title": project["dataset"],
            "address": f"https://huggingface.co/datasets/{project['dataset']}",
            "licence": project["licence"],
        }
        await store.add_examples(own_ai, session, SYSTEM, own, workspace, pairs, "hugging_face", credit)
        await store.apply_check(own_ai, session, own)
        if own.kind == "sort":
            await _open_with_simple(own_ai, session, own, workspace)
        await session.commit()
    if own.kind == "write":
        _open_later(own_ai, own.id)


def _open_later(own_ai: Own, own_id) -> None:
    """A writing job needs Token Factory to open; its calls take minutes, so start-up does not wait."""
    if not own_ai.lm.llm.connected:
        return
    task = asyncio.create_task(_open_with_instructions(own_ai, own_id))
    own_ai.tasks.add(task)
    task.add_done_callback(own_ai.tasks.discard)


async def _open_with_instructions(own_ai: Own, own_id) -> None:
    async with own_ai.sessions() as session:
        own = await session.get(OwnAi, own_id)
        await store.apply_split(own_ai, session, own)
        parts = await store.parts_of(session, own)
        await session.commit()
    # No session is held while the calls are made.
    try:
        better = await improve(own_ai.lm, own.kind, own.goal, own.answers, parts.learn, parts.tune, ROUNDS)
        limit = max_tokens(own.kind)
        plain = ways.recipe_prompt(own.kind, own.goal, own.answers)
        before = await own_ai.lm.answers(plain, parts.exam, limit)
        after = await own_ai.lm.answers(better.prompt, parts.exam, limit)
        votes, right, total = await second_ai.judge(own_ai.lm, own.goal, parts.exam, after, before)
    except (Rejected, LlmUnavailable) as error:
        logger.warning("A ready-made project is left closed: %s", error)
        return
    async with own_ai.sessions() as session:
        own = await session.get(OwnAi, own_id)
        workspace = await session.get(Workspace, own.workspace_id)
        model = await store.new_model(session, own, "instructions", {"prompt": better.prompt}, better.shown)
        second = {"votes": votes, "control_right": right, "control_total": total}
        model.results = model.results | {"tune": better.tune, "second_ai": second}
        store.sit(model, own, parts.exam, after, before, votes)
        report = await store.referee_model(own_ai, own.kind, model)
        if report.outcome != "blocked":
            await live.make_live(session, SYSTEM, own, model, workspace)
        await session.commit()


async def _open_with_simple(own_ai: Own, session, own: OwnAi, workspace: Workspace) -> None:
    await store.apply_split(own_ai, session, own)
    parts = await store.parts_of(session, own)
    fitted = ways.fit(parts.learn, parts.tune, own.answers)
    model = await store.new_model(session, own, "simple", {"model": fitted.dump()}, parts.learn)
    said = fitted.answer_many([row.question for row in parts.exam])
    store.sit(model, own, parts.exam, dict(zip((r.id for r in parts.exam), said, strict=True)), None)
    report = await store.referee_model(own_ai, own.kind, model)
    if report.outcome != "blocked":
        await live.make_live(session, SYSTEM, own, model, workspace)
