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

# A hair under the referee's 0.9: the two work the likeness out differently, and no pair it calls near may
# be split apart here.
NEAR = 0.899
# The fingerprint of a text's patterns. It estimates a likeness within about 0.01, so only pairs whose
# estimate is within BAND of NEAR are worked out exactly.
SKETCH_BITS = 13
BAND = 0.05
# Texts holding no more different patterns than this are compared exactly and all at once.
DENSE_COLUMNS = 2**15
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
    """The text's character patterns of 3 to 5 as sorted 64-bit codes, and their counts at unit length."""
    chars = np.frombuffer(text.encode("utf-32-le", "surrogatepass"), dtype=np.uint32).astype(np.uint64)
    window, codes = chars, []
    for length in range(2, 6):
        window = window[:-1] * np.uint64(1_000_003) + chars[length - 1 :]
        if length >= 3:
            codes.append((window + np.uint64(length)) * np.uint64(0x9E3779B97F4A7C15))
    found, counts = np.unique(np.concatenate(codes), return_counts=True)
    return found, (counts / np.linalg.norm(counts)).astype(np.float32) if len(found) else counts


def _sketch(codes: np.ndarray, weights: np.ndarray) -> np.ndarray:
    """A short vector whose dot product with another's estimates the likeness of the two texts."""
    bucket = (codes >> np.uint64(64 - SKETCH_BITS)).astype(np.int64)
    signed = np.where(codes >> np.uint64(63 - SKETCH_BITS) & np.uint64(1), weights, -weights)
    short = np.bincount(bucket, weights=signed, minlength=1 << SKETCH_BITS).astype(np.float32)
    return short / (np.linalg.norm(short) or 1)


def _matrix(patterns: Sequence[tuple[np.ndarray, np.ndarray]]) -> csr_matrix:
    """One row per text, one column per pattern found anywhere: the exact likeness is their dot product."""
    found, columns = np.unique(np.concatenate([codes for codes, _ in patterns]), return_inverse=True)
    ends = np.cumsum([0, *(len(codes) for codes, _ in patterns)])
    values = np.concatenate([weights for _, weights in patterns])
    return csr_matrix((values, columns, ends), shape=(len(patterns), len(found)))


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
    patterns = [_patterns(text) for text in plain]
    sketches = np.zeros((len(plain), 1 << SKETCH_BITS), dtype=np.float32)
    for index, (codes, weights) in enumerate(patterns):
        sketches[index] = _sketch(codes, weights)
    vectors, band, exact = sketches, BAND, None
    for start in range(0, len(plain), BLOCK):
        likely = vectors[start : start + BLOCK] @ vectors.T
        if exact is None and np.count_nonzero(np.abs(likely - NEAR) < band) > 10 * len(plain):
            # Many texts built from the same few words: pair by pair would take minutes.
            exact = _matrix(patterns)
            if exact.shape[1] <= DENSE_COLUMNS:
                vectors, band = exact.toarray().astype(np.float32), 0.0
                likely = vectors[start : start + BLOCK] @ vectors.T
        for later, row in enumerate(likely, start=start):
            estimate = row[:later]
            near = np.nonzero(estimate >= NEAR + band)[0]
            unsure = np.nonzero((estimate >= NEAR - band) & (estimate < NEAR + band))[0]
            if len(unsure):
                if exact is None:
                    exact = _matrix(patterns)
                alike = exact[unsure] @ exact[later].toarray().ravel()
                near = np.concatenate([near, unsure[alike >= NEAR]])
            pairs.update((earlier, later) for earlier in near.tolist())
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
