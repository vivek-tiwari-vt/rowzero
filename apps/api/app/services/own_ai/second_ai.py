"""Nemotron 3.5 Super VL beside Lightning: the judge of "write" jobs (spec 9.7) and the check on written
examples (9.3)."""

import asyncio
import json
import random
import uuid
from collections.abc import Sequence

from app.schemas.own_ai import OwnAiKind
from app.services.nebius_llm import LlmReplyInvalid, parse_json
from app.services.own_ai.examples import Row, listed_answer
from app.services.own_ai.instructions import AT_ONCE, Lm, max_tokens
from app.services.own_ai.scoring import Vote
from app.services.own_ai.ways import read_answer

CONTROLS = 10
SEED = 20261221
JUDGE = (
    "Two answers to the same question are shown, A and B. Say which one answers it better, as the goal below "
    "asks. Reply with one letter: A or B. Reply with the letter N if neither is better.\nGoal: "
)


async def _preferred(lm: Lm, goal: str, question: str, first: str, second: str) -> str:
    said = await lm.ask(
        JUDGE + goal, f"Question: {question}\n\nA: {first}\n\nB: {second}", 5, role="reasoning"
    )
    return said.strip()[:1].upper()


async def _vote(lm: Lm, goal: str, question: str, new: str, start: str) -> Vote:
    """A win counts only when both orders agree."""
    one, two = (
        await _preferred(lm, goal, question, new, start),
        await _preferred(lm, goal, question, start, new),
    )
    if (one, two) == ("A", "B"):
        return "new"
    return "start" if (one, two) == ("B", "A") else "neither"


async def judge(
    lm: Lm, goal: str, exam: Sequence[Row], after: dict[str, str], before: dict[str, str]
) -> tuple[dict[str, Vote], int, int]:
    """The vote on every exam row, and how many of the pairs with a known worse answer it got right."""
    gate = asyncio.Semaphore(AT_ONCE)

    async def vote(question: str, new: str, start: str) -> Vote:
        async with gate:
            return await _vote(lm, goal, question, new, start)

    votes = await asyncio.gather(*(vote(r.question, after[r.id], before[r.id]) for r in exam))
    # The known worse answer is the right answer to another question.
    rng = random.Random(SEED)
    rows = sorted(exam, key=lambda r: r.id)
    pairs = []
    for index in range(CONTROLS):
        row = rows[index % len(rows)]
        others = [r.answer for r in rows if r.answer != row.answer]
        if others:
            pairs.append((row, rng.choice(others)))
    checked = await asyncio.gather(*(vote(r.question, r.answer, worse) for r, worse in pairs))
    return {r.id: v for r, v in zip(exam, votes, strict=True)}, checked.count("new"), len(pairs)


async def write_examples(
    lm: Lm, kind: OwnAiKind, goal: str, answers: list[str], shown: Sequence[Row], count: int
) -> tuple[list[Row], set[str]]:
    """Up to `count` new examples from Lightning, and the ids Super VL disagrees with.

    Super VL answers each question without seeing the written answer.
    """
    rng = random.Random(SEED)
    gate = asyncio.Semaphore(AT_ONCE)
    listed = f" The answer must be one of: {', '.join(answers)}." if kind == "sort" else ""
    write = (
        f"You write training examples for this job: {goal}.{listed} Write one new example unlike the ones "
        'shown. Reply with JSON only: {"question": "...", "answer": "..."}'
    )

    async def one(number: int) -> tuple[Row, bool] | None:
        seen = rng.sample(list(shown), min(len(shown), 5))
        async with gate:
            text = await lm.ask(
                write,
                f"Example {number + 1}. Shown:\n"
                + json.dumps([{"question": r.question, "answer": r.answer} for r in seen]),
                400,
            )
            try:
                made = parse_json(text)
                question, answer = str(made["question"]).strip(), str(made["answer"]).strip()
            except (LlmReplyInvalid, KeyError):
                return None
            if kind == "sort":
                answer = listed_answer(answer, answers) or ""
            if not question or not answer or max(len(question), len(answer)) > 4000:
                return None
            said = await lm.ask(goal + listed, question, max_tokens(kind), role="reasoning")
        differs = kind == "sort" and read_answer(said, answers) != answer
        return Row(str(uuid.uuid4()), question, answer, "made_up"), differs

    made = [found for found in await asyncio.gather(*(one(n) for n in range(count))) if found]
    return [row for row, _ in made], {row.id for row, differs in made if differs}
