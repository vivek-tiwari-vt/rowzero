"""Use a bundled fictional sorter for a repeatable demo, or import the public projects in the background."""

import asyncio
import logging
import time
from datetime import datetime, timedelta

from sqlalchemy import select

from app.models.entities import OwnAi, Workspace
from app.services.access import SYSTEM
from app.services.nebius_llm import LlmUnavailable
from app.services.own_ai import live, second_ai, store, ways
from app.services.own_ai.hub import HubClient
from app.services.own_ai.instructions import improve, max_tokens
from app.services.own_ai.store import Own
from app.services.workspaces import NotFound, Rejected

logger = logging.getLogger(__name__)
ROUNDS = 3
# Minutes to wait after the first, second, third and every later failed attempt.
WAITS = (1, 3, 10, 60)

FREIGHT = {
    "business": "fintech_checkout",
    "slug": "sort-freight-messages",
    "name": "Sort freight messages",
    "kind": "sort",
    "goal": "Route the shop's shipping messages. These fictional examples repeat phrases, so the score is for practice.",
    "answers": ["paperwork", "route", "billing"],
    "file": "freight-messages.txt",
}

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


class ReadyMade:
    """Hub downloads run in the background. The bundled sorter is ready before the first request."""

    def __init__(self, own_ai: Own) -> None:
        self.own_ai = own_ai
        # It never forgets an answer, so another attempt asks only for what is missing.
        self.hub = HubClient(own_ai.hub_http, None, clock=lambda: 0.0)
        self.failures = 0
        self.due: datetime | None = None
        self.task: asyncio.Task | None = None
        self.done = False
        # Not looked at again: the writing project's calls cost money and may still be running.
        self.brought: set[str] = set()

    async def beat(self, now: datetime) -> None:
        if self.done or (self.task and not self.task.done()) or (self.due and now < self.due):
            return
        if self.own_ai.settings.bundled_demo_sorter:
            # An immediate visitor must see the fitted example even when the Hub is unreachable.
            await _bring(self.own_ai, self.hub, FREIGHT)
            self.done = True
            return
        self.task = asyncio.create_task(self._attempt(now))
        self.own_ai.tasks.add(self.task)
        self.task.add_done_callback(self.own_ai.tasks.discard)

    async def _attempt(self, now: datetime) -> None:
        started, missing = time.monotonic(), False
        for project in PROJECTS:
            if project["slug"] in self.brought:
                continue
            try:
                await _bring(self.own_ai, self.hub, project)
                self.brought.add(project["slug"])
            except (NotFound, Rejected) as error:
                logger.warning("The ready-made project %s is not there yet: %s", project["slug"], error)
                missing = True
            except Exception:
                logger.exception("The ready-made project %s could not be made", project["slug"])
                missing = True
        if missing:
            # The wait runs from the failure, and an attempt can take longer than the first wait.
            took = timedelta(seconds=time.monotonic() - started)
            self.due = now + took + timedelta(minutes=WAITS[min(self.failures, len(WAITS) - 1)])
            self.failures += 1
        else:
            self.done = True
            self.hub = None


async def _bring(own_ai: Own, hub: HubClient, project: dict) -> None:
    async with own_ai.sessions() as session:
        business = await session.scalar(select(Workspace.id).where(Workspace.slug == project["business"]))
        there = await session.scalar(select(OwnAi).where(OwnAi.slug == project["slug"]))
        if there:
            # Seeded without a key, or the calls failed: it is tried again.
            if there.kind == "write" and not await store.models_of(session, there):
                _open_later(own_ai, there.id)
            return
    if business is None:
        logger.warning("The ready-made project %s is left out: no such demo business.", project["slug"])
        return
    answers = project["answers"]
    if filename := project.get("file"):
        lines = (own_ai.settings.datasets_dir / filename).read_text(encoding="utf-8").splitlines()
        pairs = [(message, label) for message, label in (line.rsplit(" | ", 1) for line in lines)]
        source, credit = "typed", None
    else:
        # No session is held while Hugging Face is read.
        pairs = await hub.dataset_rows(project["dataset"], *project["columns"], answers, project["rows"])
        source = "hugging_face"
        credit = {
            "title": project["dataset"],
            "address": f"https://huggingface.co/datasets/{project['dataset']}",
            "licence": project["licence"],
        }
    async with own_ai.sessions() as session:
        workspace = await session.get(Workspace, business)
        own = OwnAi(
            workspace_id=business,
            **{name: project[name] for name in ("slug", "name", "kind", "goal", "answers")},
        )
        session.add(own)
        await session.flush()
        await store.add_examples(own_ai, session, SYSTEM, own, workspace, pairs, source, credit)
        await store.apply_check(own_ai, session, own)
        if own.kind == "sort":
            await _open_with_simple(own_ai, session, own, workspace)
        await session.commit()
    logger.info("The ready-made project %s is here, with %d rows.", project["slug"], len(pairs))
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
    async with own_ai.heavy:
        fitted = await asyncio.to_thread(ways.fit, parts.learn, parts.tune, own.answers)
    model = await store.new_model(session, own, "simple", {"model": fitted.dump()}, parts.learn)
    said = fitted.answer_many([row.question for row in parts.exam])
    store.sit(model, own, parts.exam, dict(zip((r.id for r in parts.exam), said, strict=True)), None)
    report = await store.referee_model(own_ai, own.kind, model)
    if report.outcome != "blocked":
        await live.make_live(session, SYSTEM, own, model, workspace)
