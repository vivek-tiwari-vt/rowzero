"""The examples an own AI learns from: the checks, the split, the exam's seal (spec 9.3). Pure functions."""

import hashlib
import json
import random
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, replace

import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.preprocessing import normalize

from app.schemas.own_ai import ExampleSource, OwnAiKind, TextCheck
from app.services.profiler import scrub_text
from app.services.workspaces import Rejected

NEAR = 0.9 - 1e-9
MAX_CHARS = 4000
MIN_KEPT = 10
MAX_EXAM = 240
SEED = 20261221
BLOCK = 500


@dataclass(frozen=True)
class Row:
    id: str
    question: str
    answer: str | None
    source: ExampleSource


@dataclass(frozen=True)
class Checked:
    """`found` lists what each row id was caught by (rows with nothing are absent); `removed` are copies."""

    found: dict[str, list[TextCheck]]
    removed: frozenset[str]


@dataclass(frozen=True)
class Split:
    learn: list[Row]
    tune: list[Row]
    exam: list[Row]


def scrubbed(rows: Sequence[Row], key: bytes) -> list[Row]:
    """The rows with personal details replaced. Do this before a row is stored."""
    return [
        replace(
            row,
            question=scrub_text(row.question, key),
            answer=None if row.answer is None else scrub_text(row.answer, key),
        )
        for row in rows
    ]


def _plain(text: str) -> str:
    return " ".join(text.casefold().split())


def _near_pairs(texts: Sequence[str]) -> list[tuple[int, int]]:
    """Every pair (earlier, later) that reads the same: equal, or cosine of character patterns 0.9 or more.

    No IDF: the likeness of two texts must not depend on what else is in the list.
    """
    # shortcut: 2,000 texts take 1 s at 300 characters and 20 s at the 4,000 limit; call it off the event
    # loop, and index candidates first if long texts turn out to be common.
    plain = [_plain(text) for text in texts]
    pairs = set()
    first: dict[str, int] = {}
    for index, text in enumerate(plain):
        if text in first:
            pairs.add((first[text], index))
        first.setdefault(text, index)
    if any(len(text) >= 3 for text in plain):
        counts = CountVectorizer(analyzer="char", ngram_range=(3, 5)).fit_transform(plain)
        vectors = normalize(counts.astype(np.float64))
        for start in range(0, len(plain), BLOCK):
            product = (vectors[start : start + BLOCK] @ vectors.T).tocoo()
            keep = product.data >= NEAR
            rows, columns = product.row[keep] + start, product.col[keep]
            pairs.update((int(j), int(i)) for i, j in zip(rows, columns, strict=True) if j < i)
    return sorted(pairs, key=lambda pair: (pair[1], pair[0]))


def _groups(count: int, pairs: Sequence[tuple[int, int]]) -> list[int]:
    """One group number per row; rows joined by any chain of near pairs share it."""
    parent = list(range(count))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in pairs:
        parent[root(b)] = root(a)
    return [root(i) for i in range(count)]


def check(rows: Sequence[Row], kind: OwnAiKind, answers: Sequence[str]) -> Checked:
    """The checks of 9.3 over the rows, oldest first: of two copies the earlier one stays.

    Copies are removed. A near copy with another answer in a "sort" job is not a copy ("turn it on" and
    "turn it off" read almost alike); both stay and the split keeps them together.
    """
    found: dict[str, list[TextCheck]] = {}
    removed: set[str] = set()

    def note(row: Row, what: TextCheck) -> None:
        if what not in found.setdefault(row.id, []):
            found[row.id].append(what)

    listed = {_plain(answer) for answer in answers}
    given = [_plain(row.answer or "") for row in rows]
    for row, answer in zip(rows, given, strict=True):
        if not answer:
            note(row, "no_answer")
        elif kind == "sort" and answer not in listed:
            note(row, "answer_not_listed")
        if len(row.question) > MAX_CHARS or len(row.answer or "") > MAX_CHARS:
            note(row, "too_long")

    questions = [_plain(row.question) for row in rows]
    for i, j in _near_pairs(questions):
        if rows[i].id in removed or rows[j].id in removed:
            continue
        same_question = questions[i] == questions[j]
        if same_question and given[i] == given[j]:
            note(rows[j], "exact_copy")
        elif same_question and given[i] and given[j]:
            note(rows[i], "two_answers")
            note(rows[j], "two_answers")
            continue
        elif not same_question and (kind == "write" or given[i] == given[j]):
            note(rows[j], "near_copy")
        else:
            continue
        removed.add(rows[j].id)
    return Checked(found, frozenset(removed))


def _shares(sizes: dict[str, int], total: int) -> dict[str, int]:
    """`total` places handed out in proportion to `sizes`, largest remainder first."""
    whole = sum(sizes.values())
    exact = {key: total * size / whole for key, size in sizes.items()}
    share = {key: int(value) for key, value in exact.items()}
    by_remainder = sorted(sizes, key=lambda key: (share[key] - exact[key], key))
    for key in by_remainder[: total - sum(share.values())]:
        share[key] += 1
    return share


def split(rows: Sequence[Row], kind: OwnAiKind, seed: int = SEED) -> Split:
    """70 learn, 10 tune, 20 exam (at most 240), by group of near copies, each answer keeping its share.

    Give it the kept rows; rows without an answer are left out. Written ("made_up") rows only ever learn,
    and one that reads like a tune or exam question is left out. The order of `rows` does not matter.
    """
    usable = sorted((row for row in rows if _plain(row.answer or "")), key=lambda row: row.id)
    real = [row for row in usable if row.source != "made_up"]
    if len(real) < MIN_KEPT:
        raise Rejected(f"At least {MIN_KEPT} examples with an answer are needed; there are {len(real)}.")

    groups: dict[int, list[Row]] = {}
    pairs = _near_pairs([row.question for row in real])
    for row, group in zip(real, _groups(len(real), pairs), strict=True):
        groups.setdefault(group, []).append(row)
    strata: dict[str, list[list[Row]]] = {}
    for members in groups.values():
        counted = Counter(_plain(row.answer) for row in members)
        label = min(counted, key=lambda a: (-counted[a], a)) if kind == "sort" else ""
        strata.setdefault(label, []).append(members)

    sizes = {label: sum(map(len, found)) for label, found in strata.items()}
    exam_places = _shares(sizes, min(round(0.2 * len(real)), MAX_EXAM))
    tune_places = _shares(sizes, round(0.1 * len(real)))
    parts = Split([], [], [])
    rng = random.Random(seed)
    for label in sorted(strata):
        found = strata[label]
        rng.shuffle(found)
        exam_left, tune_left = exam_places[label], tune_places[label]
        for members in found:
            if len(members) <= exam_left:
                exam_left -= len(members)
                parts.exam.extend(members)
            elif len(members) <= tune_left:
                tune_left -= len(members)
                parts.tune.extend(members)
            else:
                parts.learn.extend(members)
    if not parts.exam:
        raise Rejected("The examples are too alike to set an exam aside. Add more varied ones.")
    written = [row for row in usable if row.source == "made_up"]
    held = parts.tune + parts.exam
    kept, _ = screen_written(written, [], held, among_new=False)
    parts.learn.extend(kept)
    for part in (parts.learn, parts.tune, parts.exam):
        part.sort(key=lambda row: row.id)
    return parts


def seal(exam: Sequence[Row]) -> str:
    """SHA-256 over the exam's ids, questions and answers, in any order."""
    triples = sorted([row.id, row.question, row.answer] for row in exam)
    return hashlib.sha256(json.dumps(triples, separators=(",", ":")).encode()).hexdigest()


def screen_written(
    new: Sequence[Row], learn: Sequence[Row], exam: Sequence[Row], *, among_new: bool = True
) -> tuple[list[Row], dict[str, int]]:
    """The written examples worth keeping, and how many were dropped for each reason.

    Pass the tune rows along with `exam`, so neither is written again.
    """
    texts = [row.question for row in (*exam, *learn, *new)]
    first_learn, first_new = len(exam), len(exam) + len(learn)
    near: dict[int, list[int]] = {}
    for i, j in _near_pairs(texts):
        if j >= first_new:
            near.setdefault(j, []).append(i)
    kept: list[Row] = []
    reasons: Counter[str] = Counter()
    dropped: set[int] = set()
    for index, row in enumerate(new, start=first_new):
        earlier = near.get(index, [])
        if not _plain(row.answer or ""):
            reason = "no_answer"
        elif any(i < first_learn for i in earlier):
            reason = "near_exam"
        elif any(first_learn <= i < first_new for i in earlier):
            reason = "near_learn"
        elif among_new and any(i >= first_new and i not in dropped for i in earlier):
            reason = "near_another"
        else:
            kept.append(row)
            continue
        dropped.add(index)
        reasons[reason] += 1
    return kept, dict(reasons)
