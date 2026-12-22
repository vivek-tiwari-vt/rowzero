"""Recomputes a score from the sealed exam and the stored answers, and blocks what does not agree (9.7).

It deliberately shares no code with the scorer, the ways or the examples (import-linter forbids it), so
a mistake or a trick there cannot also pass here.
"""

import hashlib
import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

import numpy as np
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import HashingVectorizer

from app.schemas.own_ai import (
    CheckResult,
    ClaimVerdict,
    OwnAiKind,
    RefereeCheck,
    RefereeOutcome,
    RefereeReport,
)

RESAMPLES = 2000
SEED = 20261221
TOLERANCE = 1e-6
NEAR = 0.9 - 1e-9
ROUGH_ROWS = 100
ROUGH_PER_ANSWER = 30
MAX_FIGURE = 20
# A year is a figure too: every figure has to be a score, so "in 2026 it scored 82" is blocked.
FIGURE = re.compile(r"(?:(?<![^\s(])-)?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:[.,]\d+)?|\.\d+")

Vote = Literal["new", "start", "neither"]


@dataclass(frozen=True)
class ExamRow:
    id: str
    question: str
    answer: str


@dataclass(frozen=True)
class Sitting:
    """One model's stored answers. `after` and `start` are (row id, listed answer or None) for every
    stored answer, duplicates included. For "write" jobs `votes` are the second AI's (row id, preference)
    and `control_right` of `control_total` the pairs with a known worse answer that it got right."""

    kind: OwnAiKind
    after: Sequence[tuple[str, str | None]]
    start: Sequence[tuple[str, str | None]] = ()
    votes: Sequence[tuple[str, Vote]] = ()
    control_right: int = 0
    control_total: int = 0
    learned: Sequence[tuple[str, int]] = ()
    """For "sort": each answer and how many learning examples had it."""


@dataclass(frozen=True)
class Recomputed:
    score: float
    low: float
    high: float
    versus_start: Literal["better", "same", "worse"] | None
    """None for a "sort" job with no answers from before training."""
    guess: float | None = None
    """What always giving the most common learning answer scores, for "sort"."""


def _seal(exam: Sequence[ExamRow]) -> str:
    triples = sorted([row.id, row.question, row.answer] for row in exam)
    return hashlib.sha256(json.dumps(triples, separators=(",", ":")).encode()).hexdigest()


def _seen(exam: Sequence[ExamRow], learning: Sequence[str]) -> int:
    """How many exam questions are among the learning ones, word for word or nearly."""
    asked = [" ".join(row.question.casefold().split()) for row in exam]
    learned = [" ".join(text.casefold().split()) for text in learning]
    if not asked or not learned:
        return 0
    same = set(learned)
    seen = np.array([text in same for text in asked])
    # Hashed, so memory does not grow with a dictionary of every pattern; so many places that two
    # patterns all but never share one. The learning texts go through in small batches for the same reason.
    hashed = HashingVectorizer(
        analyzer="char", ngram_range=(3, 5), n_features=2**31 - 1, alternate_sign=False
    )
    ours = hashed.transform(asked)
    for start in range(0, len(learned), 200):
        theirs = hashed.transform(learned[start : start + 200])
        # Number the places in use from nought: a transpose 2**31 wide would not fit in memory.
        used, places = np.unique(np.concatenate([ours.indices, theirs.indices]), return_inverse=True)
        a, b = (
            csr_matrix((m.data, at, m.indptr), shape=(m.shape[0], len(used)))
            for m, at in ((ours, places[: ours.nnz]), (theirs, places[ours.nnz :]))
        )
        seen |= (a @ b.T).max(axis=1).toarray().ravel() >= NEAR
    return int(seen.sum())


def _macro_f1(true: np.ndarray, said: np.ndarray, classes: int) -> np.ndarray:
    """Macro-F1 x 100 of each line of `true` against `said`, over the classes that line holds.
    -1 in `said` is an answer off the list."""
    lines = np.arange(len(true))[:, None] * classes

    def counted(codes: np.ndarray, mask: np.ndarray) -> np.ndarray:
        return np.bincount((lines + codes)[mask], minlength=len(true) * classes).reshape(-1, classes)

    hits = counted(true, true == said)
    actual = counted(true, np.ones(true.shape, dtype=bool))
    total = actual + counted(said, said >= 0)
    scores = np.divide(2 * hits, total, out=np.zeros(hits.shape), where=total > 0)
    return 100 * (scores * (actual > 0)).sum(1) / (actual > 0).sum(1)


def recompute(exam: Sequence[ExamRow], sitting: Sitting) -> Recomputed:
    """The score and its 95% range, from the rows alone. A missing answer counts as wrong."""
    guess = None
    rows = sorted(exam, key=lambda row: row.id)
    draws = np.random.default_rng(SEED).integers(0, len(rows), (RESAMPLES, len(rows)))
    if sitting.kind == "write":
        votes = dict(sitting.votes)
        won = np.array([votes.get(row.id) == "new" for row in rows], dtype=float)
        lost = np.array([votes.get(row.id) == "start" for row in rows], dtype=float)
        score = float(100 * won.mean())
        samples = 100 * won[draws].mean(1)
        gains = (won - lost)[draws].mean(1)
    else:
        codes = {label: k for k, label in enumerate(sorted({row.answer for row in rows}))}
        true = np.array([codes[row.answer] for row in rows])

        def coded(answers: Sequence[tuple[str, str | None]]) -> np.ndarray:
            said = dict(answers)
            return np.array([codes.get(said.get(row.id), -1) for row in rows])

        after, start = coded(sitting.after), coded(sitting.start)
        score = float(_macro_f1(true[None], after[None], len(codes))[0])
        samples = _macro_f1(true[draws], after[draws], len(codes))
        gains = samples - _macro_f1(true[draws], start[draws], len(codes)) if sitting.start else None
        if sitting.learned:
            common = min(sitting.learned, key=lambda pair: (-pair[1], pair[0]))[0]
            said = np.full((1, len(rows)), codes.get(common, -1))
            guess = float(_macro_f1(true[None], said, len(codes))[0])
    low, high = np.percentile(samples, [2.5, 97.5])
    versus = None
    if gains is not None:
        worst, best = np.percentile(gains, [2.5, 97.5])
        versus = "better" if worst > 1e-9 else "worse" if best < -1e-9 else "same"
    return Recomputed(score, float(low), float(high), versus, guess)


def _result(
    check: RefereeCheck, ok: bool, expected, found, otherwise: RefereeOutcome = "blocked"
) -> CheckResult:
    return CheckResult(check=check, outcome="passed" if ok else otherwise, expected=expected, found=found)


def judge(
    exam: Sequence[ExamRow],
    learning: Sequence[str],
    sitting: Sitting,
    sealed: str,
    reported_score: float,
) -> RefereeReport:
    """Every check of 9.7. `learning` is every question the model learned from or was shown, `sealed` the
    seal taken before training. Scores agree when they differ by no more than rounding in the arithmetic."""
    seal = _seal(exam)
    ids = [row.id for row in exam]
    stored = sorted(i for i, _ in sitting.votes) if sitting.kind == "write" else None
    answered = sorted(i for i, _ in sitting.after)
    before = sorted(i for i, _ in sitting.start)
    seen = _seen(exam, learning)
    real = recompute(exam, sitting)

    wanted = sorted(ids)
    short = before if before and before != wanted else answered
    complete = short == wanted and len(set(ids)) == len(ids)
    checks = [
        _result("same_exam", seal == sealed, sealed, seal),
        _result("not_seen", not seen, 0, seen),
        _result("all_answered", complete, len(ids), len(short)),
        _result(
            "score_matches",
            abs(real.score - reported_score) <= TOLERANCE,
            round(real.score, 2),
            round(reported_score, 2),
        ),
    ]
    if stored is not None:
        judged = len(set(stored) & set(ids))
        tested = sitting.control_total >= 10 and sitting.control_right * 10 >= sitting.control_total * 9
        sound = tested and judged * 10 >= len(ids) * 9 and len(stored) == len(set(stored))
        checks.append(
            _result(
                "second_ai",
                sound,
                "9 in 10 of its test pairs right and of the exam judged",
                f"{sitting.control_right} of {sitting.control_total} right, {judged} of {len(ids)} judged",
            )
        )
    rarest = min((sum(r.answer == a for r in exam) for a in {r.answer for r in exam}), default=0)
    few_of_one = len(exam) >= ROUGH_ROWS and sitting.kind == "sort" and rarest < ROUGH_PER_ANSWER
    needed, held = (ROUGH_PER_ANSWER, rarest) if few_of_one else (ROUGH_ROWS, len(exam))
    checks.append(_result("enough_rows", held >= needed, needed, held, "caution"))
    if real.versus_start is None and real.guess is not None:
        # Nothing was asked before training, so it has to beat a guess: one that does not is not opened.
        beats = real.low > real.guess + TOLERANCE
        checks.append(_result("beats_guess", beats, round(real.guess, 2), round(real.low, 2)))
    else:
        better = real.versus_start == "better"
        checks.append(_result("beats_start", better, "better", real.versus_start, "caution"))
    outcomes = {check.outcome for check in checks}
    return RefereeReport(
        outcome=next((o for o in ("blocked", "caution") if o in outcomes), "passed"),
        checks=checks,
        reported_score=reported_score,
        recomputed_score=real.score,
        seal=seal,
    )


def _written_as(score: float, figure: str) -> bool:
    """Whether the score, rounded to the digits the figure is written with, is that figure."""
    decimals = len(figure.partition(".")[2])
    return Decimal(repr(score)).quantize(Decimal(1).scaleb(-decimals), ROUND_HALF_UP) == Decimal(figure)


def check_claim(text: str, exam: Recomputed) -> ClaimVerdict:
    """Passes a claim only when every figure written in digits is the score or an end of its range.

    Number words are not read. "F1" is the name of the score, not a figure.
    """
    figures = []
    for found in FIGURE.findall(re.sub(r"(?i)\bf1\b", " ", text)):
        grouped = re.fullmatch(r"-?\d{1,3}(,\d{3})+(\.\d+)?", found)
        decimal_comma = not grouped and found.count(",") == 1 and "." not in found
        figures.append(found.replace(",", "." if decimal_comma else ""))
    # Longer than any score is written: blocked without ever being turned into a number.
    readable = [figure for figure in figures if len(figure) <= MAX_FIGURE]
    real = (exam.score, exam.low, exam.high)
    if not figures:
        outcome = "no_figure"
    elif readable == figures and all(any(_written_as(v, figure) for v in real) for figure in figures):
        outcome = "passed"
    else:
        outcome = "blocked"
    return ClaimVerdict(
        outcome=outcome,
        claimed=[float(figure) for figure in readable],
        real_score=exam.score,
        low=exam.low,
        high=exam.high,
    )
