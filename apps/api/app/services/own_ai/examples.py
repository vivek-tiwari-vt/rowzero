"""The examples an own AI learns from: the checks, the split, the exam's seal (spec 9.3). Pure functions."""

import hashlib
import json
import random
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, replace

import numpy as np
from scipy.sparse import csr_matrix

from app.schemas.own_ai import ExampleSource, OwnAiKind, TextCheck
from app.services.profiler import scrub_text
from app.services.workspaces import Rejected

# A hair under the referee's 0.9: patterns are hashed to 2**24 places here and 2**31 there, which moves a
# likeness by up to 0.0005, and no pair the referee calls near may be split apart here.
NEAR = 0.898
PLACE_BITS = 24
# The places filled by most texts are compared as a dense block (131 MB at 2,000 texts), the rest sparse.
# This changes only the time taken, not the likeness.
COMMON_PATTERNS = 2**14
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
    """`rows` are the ones to store: a "sort" answer on the list is spelled as the list spells it.
    `found` lists what each row id was caught by (rows with nothing are absent); `removed` are copies.
    `group` gives every row the id of the first row it is a near copy of, directly or through others."""

    rows: list[Row]
    found: dict[str, list[TextCheck]]
    removed: frozenset[str]
    group: dict[str, str]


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


def _patterns(text: str) -> tuple[np.ndarray, np.ndarray]:
    """The text's character patterns of 3 to 5, hashed: their places, and their counts at unit length."""
    chars = np.frombuffer(text.encode("utf-32-le", "surrogatepass"), dtype=np.uint32).astype(np.uint64)
    window, places = chars, []
    for length in range(2, 6):
        window = window[:-1] * np.uint64(1_000_003) + chars[length - 1 :]
        if length >= 3:
            mixed = (window + np.uint64(length)) * np.uint64(0x9E3779B97F4A7C15)
            places.append((mixed >> np.uint64(64 - PLACE_BITS)).astype(np.int32))
    found, counts = np.unique(np.concatenate(places), return_counts=True)
    return found, (counts / (np.linalg.norm(counts) or 1)).astype(np.float32)


def _common_and_rare(texts: Sequence[str]) -> tuple[np.ndarray, csr_matrix]:
    """One row of patterns per text, split by column: the places most texts fill, dense; the others, sparse."""
    patterns = [_patterns(text) for text in texts]
    # The places in use and how many texts fill each. Only these get a column, so a small job stays small.
    held = np.zeros(1 << PLACE_BITS, dtype=np.int32)
    for places, _ in patterns:
        held[places] += 1  # a text names each of its places once
    used = np.flatnonzero(held)
    held_by = held[used]
    column = np.empty(1 << PLACE_BITS, dtype=np.int32)  # only the places in use are ever read
    column[used] = np.arange(len(used))
    width = min(COMMON_PATTERNS, len(used))
    slot = np.full(len(used), -1, dtype=np.int32)
    if width:
        slot[np.argpartition(held_by, -width)[-width:]] = np.arange(width)
    dense = np.zeros((len(texts), width), dtype=np.float32)
    rare: list[tuple[np.ndarray, np.ndarray]] = []
    for row, (places, weights) in enumerate(patterns):
        columns = column[places]
        at = slot[columns]
        common = at >= 0
        dense[row, at[common]] = weights[common]
        rare.append((columns[~common], weights[~common]))
        patterns[row] = None  # freed as it goes, so the texts are not held twice
    columns, weights = (np.concatenate(part) for part in zip(*rare, strict=True))
    ends = np.cumsum([0, *(len(found) for found, _ in rare)])
    return dense, csr_matrix((weights, columns, ends), shape=(len(texts), len(used)))


def _near_pairs(texts: Sequence[str]) -> list[tuple[int, int]]:
    """Every pair (earlier, later) that reads the same: equal, or cosine of character patterns 0.9 or more.

    No IDF: the likeness of two texts must not depend on what else is in the list.
    """
    plain = [_plain(text) for text in texts]
    pairs = set()
    first: dict[str, int] = {}
    for index, text in enumerate(plain):
        if text in first:
            pairs.add((first[text], index))
        first.setdefault(text, index)
    if not plain:
        return []
    dense, rare = _common_and_rare(plain)
    theirs = rare.T.tocsr()
    # The rare places can add at most the product of their lengths to a pair's likeness.
    reach = np.sqrt(np.asarray(rare.multiply(rare).sum(axis=1)).ravel())
    for start in range(0, len(plain), BLOCK):
        likeness = dense[start : start + BLOCK] @ dense.T
        most = likeness + np.outer(reach[start : start + BLOCK], reach)
        if np.tril((likeness < NEAR) & (most >= NEAR), start - 1).any():
            rest = (rare[start : start + BLOCK] @ theirs).tocoo()
            likeness[rest.row, rest.col] += rest.data
        for later, row in enumerate(likeness, start=start):
            pairs.update((earlier, later) for earlier in np.nonzero(row[:later] >= NEAR)[0].tolist())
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


def listed_answer(answer: str | None, answers: Sequence[str]) -> str | None:
    """The listed spelling of an answer, ignoring case and spacing, or None when it is not on the list."""
    said = _plain(answer or "")
    return next((one for one in answers if _plain(one) == said), None)


def _as_listed(row: Row, kind: OwnAiKind, answers: Sequence[str]) -> Row:
    listed = listed_answer(row.answer, answers) if kind == "sort" else None
    return row if listed is None else replace(row, answer=listed)


def check(rows: Sequence[Row], kind: OwnAiKind, answers: Sequence[str]) -> Checked:
    """The checks of 9.3 over the rows, oldest first: of two copies the earlier one stays.

    Copies are removed. In a "sort" job two near copies with different answers are not copies ("turn it
    on" and "turn it off" read almost alike): both stay, flagged, and the split keeps them together.
    """
    found: dict[str, list[TextCheck]] = {}
    removed: set[str] = set()

    def note(row: Row, what: TextCheck) -> None:
        if what not in found.setdefault(row.id, []):
            found[row.id].append(what)

    rows = [_as_listed(row, kind, answers) for row in rows]
    given = [_plain(row.answer or "") for row in rows]
    for row, answer in zip(rows, given, strict=True):
        if not answer:
            note(row, "no_answer")
        elif kind == "sort" and listed_answer(row.answer, answers) is None:
            note(row, "answer_not_listed")
        if len(row.question) > MAX_CHARS or len(row.answer or "") > MAX_CHARS:
            note(row, "too_long")

    questions = [_plain(row.question) for row in rows]
    pairs = _near_pairs(questions)
    for i, j in pairs:
        if rows[i].id in removed or rows[j].id in removed:
            continue
        same_question = questions[i] == questions[j]
        if kind == "write" and not same_question:
            if given[j] and not given[i]:
                continue  # the later row is the only one of the two that can be used
        elif given[i] != given[j]:
            if given[i] and given[j]:
                note(rows[i], "two_answers")
                note(rows[j], "two_answers")
            continue
        note(rows[j], "exact_copy" if same_question and given[i] == given[j] else "near_copy")
        removed.add(rows[j].id)
    first: dict[int, str] = {}
    group = {
        row.id: first.setdefault(number, row.id)
        for row, number in zip(rows, _groups(len(rows), pairs), strict=True)
    }
    return Checked(rows, found, frozenset(removed), group)


def _shares(sizes: dict[str, int], total: int) -> dict[str, int]:
    """`total` places handed out in proportion to `sizes`, largest remainder first."""
    whole = sum(sizes.values())
    exact = {key: total * size / whole for key, size in sizes.items()}
    share = {key: int(value) for key, value in exact.items()}
    by_remainder = sorted(sizes, key=lambda key: (share[key] - exact[key], key))
    for key in by_remainder[: total - sum(share.values())]:
        share[key] += 1
    return share


def split(rows: Sequence[Row], kind: OwnAiKind, answers: Sequence[str], seed: int = SEED) -> Split:
    """70 learn, 10 tune, 20 exam (at most 240), by group of near copies, each answer keeping its share.

    Give it the kept rows; rows without an answer are left out, and so are "sort" rows whose answer is
    not one of `answers` (the others come back spelled as listed). Written ("made_up") rows only ever learn,
    and one that reads like a tune or exam question is left out. The order of `rows` does not matter.
    """
    usable = sorted(
        (
            _as_listed(row, kind, answers)
            for row in rows
            if _plain(row.answer or "") and (kind != "sort" or listed_answer(row.answer, answers))
        ),
        key=lambda row: row.id,
    )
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
