"""The `instructions` way (spec 9.2): Lightning's instructions, rewritten and tested over a few rounds.

Every Token Factory call of "Train your own AI" goes through `ask`, which holds it against the day's limit
before the call is made.
"""

import asyncio
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, date, datetime
from difflib import SequenceMatcher

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Span
from app.schemas.api import LlmUsage
from app.schemas.own_ai import OwnAiKind
from app.services.nebius_llm import NebiusLLM
from app.services.own_ai.examples import Row
from app.services.own_ai.prices import PRICES, token_prices
from app.services.own_ai.scoring import macro_f1
from app.services.own_ai.ways import read_answer, recipe_prompt
from app.services.workspaces import Rejected

FEATURE = "own_ai"
SHOWN = 10
AT_ONCE = 8
_COSTS: ContextVar[list[float] | None] = ContextVar("own_ai_costs", default=None)


@contextmanager
def counted() -> Iterator[list[float]]:
    """The dollars of each call made inside, also by the tasks started there."""
    costs: list[float] = []
    token = _COSTS.set(costs)
    try:
        yield costs
    finally:
        _COSTS.reset(token)


class Budget:
    """Today's Token Factory spending of this feature. A call reserves its dearest cost first."""

    def __init__(self, limit_usd: float) -> None:
        self.limit_usd = limit_usd
        self._day: date | None = None
        self._spent = 0.0

    def spent(self, now: datetime | None = None) -> float:
        today = (now or datetime.now(UTC)).date()
        if today != self._day:
            self._day, self._spent = today, 0.0
        return self._spent

    def add(self, usd: float) -> None:
        self._spent = self.spent() + usd

    def reserve(self, usd: float) -> None:
        if self.spent() + usd > self.limit_usd:
            raise Rejected(
                f"Today's Token Factory limit of ${self.limit_usd:.2f} is used up. It starts again at 00:00 UTC."
            )
        self.add(usd)

    async def load(self, session: AsyncSession) -> None:
        """What was spent today before a restart, from the recorded calls."""
        midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        calls = await session.scalars(
            select(Span.attributes).where(Span.name == "ai_call", Span.started_at >= midnight)
        )
        self.add(sum(c.get("cost_usd", 0) for c in calls if c.get("feature") == FEATURE))


@dataclass
class Lm:
    """The model client with the day's limit around it."""

    llm: NebiusLLM
    budget: Budget

    async def ask(self, system: str, user: str, max_tokens: int, role: str = "fast") -> str:
        model = self.llm.model(role)
        # A model that is not on the list is counted at the dearer listed price.
        sent, answered = token_prices(model) or (PRICES.super_in.usd, PRICES.super_out.usd)
        worst = ((len(system) + len(user)) / 3 * sent + max_tokens * answered) / 1e6
        self.budget.reserve(worst)
        usage = LlmUsage()
        messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        reply = await self.llm.chat(role, messages, usage, max_tokens=max_tokens, feature=FEATURE)
        if usage.prompt_tokens or usage.completion_tokens:
            actual = (usage.prompt_tokens * sent + usage.completion_tokens * answered) / 1e6
            self.budget.add(actual - worst)
            worst = actual
        if (costs := _COSTS.get()) is not None:
            costs.append(worst)
        return reply.text

    async def answers(self, prompt: str, rows: Sequence[Row], max_tokens: int) -> dict[str, str]:
        gate = asyncio.Semaphore(AT_ONCE)

        async def one(row: Row) -> tuple[str, str]:
            async with gate:
                return row.id, await self.ask(prompt, row.question, max_tokens)

        return dict(await asyncio.gather(*(one(row) for row in rows)))


def shown_examples(learn: Sequence[Row], limit: int = SHOWN) -> list[Row]:
    """Up to `limit` learning rows, taking each answer in turn."""
    by_answer: dict[str, list[Row]] = {}
    for row in learn:
        by_answer.setdefault(row.answer, []).append(row)
    queues = [sorted(rows, key=lambda r: len(r.question)) for rows in by_answer.values()]
    shown: list[Row] = []
    while len(shown) < limit and any(queues):
        shown += [queue.pop(0) for queue in queues if queue][: limit - len(shown)]
    return shown


def max_tokens(kind: OwnAiKind) -> int:
    return 30 if kind == "sort" else 300


def tune_score(kind: OwnAiKind, tune: Sequence[Row], said: dict[str, str], answers: list[str]) -> float:
    if kind == "sort":
        truth = {row.id: row.answer for row in tune}
        return macro_f1(truth, {i: read_answer(text, answers) for i, text in said.items()})
    # shortcut: likeness of characters picks between instructions; the exam itself is judged by the second AI.
    return 100 * sum(SequenceMatcher(None, r.answer, said[r.id]).ratio() for r in tune) / max(len(tune), 1)


@dataclass(frozen=True)
class Improved:
    prompt: str
    shown: list[Row]
    tune: float


async def improve(
    lm: Lm,
    kind: OwnAiKind,
    goal: str,
    answers: list[str],
    learn: Sequence[Row],
    tune: Sequence[Row],
    rounds: int,
) -> Improved:
    """Starts from the goal with the examples shown, asks for better wording, and keeps the best on `tune`."""
    shown = shown_examples(learn)

    async def tried(wording: str) -> tuple[float, str, dict[str, str]]:
        prompt = recipe_prompt(kind, wording, answers, shown)
        said = await lm.answers(prompt, tune, max_tokens(kind))
        return tune_score(kind, tune, said, answers), wording, said

    best = await tried(goal)
    for _ in range(rounds - 1):
        score, wording, said = best
        missed = [
            f"Question: {r.question}\nWanted: {r.answer}\nGot: {said[r.id]}"
            for r in tune
            if said[r.id].strip().casefold() != r.answer.strip().casefold()
        ][:8]
        if score >= 100 or not missed:
            break
        better = await lm.ask(
            "You improve the instructions given to a small language model. Reply with the new instructions only, "
            "in at most 80 words. Do not include any example.",
            "Instructions:\n" + wording + "\n\nWhere they failed:\n" + "\n".join(missed),
            300,
        )
        if better.strip():
            found = await tried(better.strip())
            if found[0] > best[0]:
                best = found
    return Improved(recipe_prompt(kind, best[1], answers, shown), shown, best[0])
