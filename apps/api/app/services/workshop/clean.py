"""The row checks of spec 6.2. Copies and unanswered rows are removed; everything else is flagged and kept."""

from collections import Counter
from collections.abc import Callable
from typing import Any

import numpy as np
from sklearn.model_selection import StratifiedKFold

from app.schemas.workshop import Check, Finding, FindingExample
from app.services.workshop.models import SEED, Trained
from app.services.workshop.pool import Row, Task, key, plain

EXAMPLES = 5
NEAR_SHARE = 0.2
FAR_OUT_IQRS = 3.0
RARE_ROWS = 5
FOLDS = 5


def exam_copy(task: Task) -> Callable[[dict[str, Any], Any], bool]:
    """Whether a row, with its answer for this job, is a copy of an exam row.

    A copy has the same value in every feature column but the free text; for a `column` job that includes
    the column being learned, which a made-up row holds only as its answer.
    """
    columns = {name: kind for name, kind in task.pool.kinds.items() if kind != "free_text"}
    exam = {key(row.masked_payload, columns) for row in task.pool.exam}
    learned = task.target if task.job == "column" else None

    def copied(values: dict[str, Any], answer: Any) -> bool:
        return key(values | {learned: answer} if learned else values, columns) in exam

    return copied


def finding(
    check: Check,
    action: str,
    rows: list[tuple[Row, str | None, Any, str | None]],
) -> Finding:
    return Finding(
        check=check,
        rows=len(rows),
        action=action,
        examples=[
            FindingExample(
                row=row.values,
                column=column,
                answer=None if answer is None else str(answer),
                suggestion=suggestion,
            )
            for row, column, answer, suggestion in rows[:EXAMPLES]
        ],
    )


def near_copies(rows: list[Row], answers: list[Any], kinds: dict[str, str]) -> list[int]:
    """Later rows far nearer to an earlier one with the same answer than rows usually are to their neighbour."""
    if len(rows) < 3:
        return []
    gaps = np.zeros((len(rows), len(rows)))
    for name, kind in kinds.items():
        cells = [plain(row.values.get(name), kind) for row in rows]
        if kind == "numeric":
            values = np.array([np.nan if c is None else c for c in cells], dtype=float)
            span = np.nanmax(values) - np.nanmin(values) if np.isfinite(values).any() else 0.0
            gap = np.abs(values[:, None] - values[None, :]) / (span or 1.0)
            gaps += np.nan_to_num(gap, nan=1.0)
        else:
            names = np.array(["" if c is None else c for c in cells], dtype=object)
            gaps += names[:, None] != names[None, :]
    gaps /= max(1, len(kinds))
    np.fill_diagonal(gaps, np.inf)
    usual = np.median(gaps.min(axis=1))
    close = gaps < NEAR_SHARE * usual
    return [i for i in range(1, len(rows)) if any(close[i, j] and answers[i] == answers[j] for j in range(i))]


def doubtful(rows: list[Row], answers: list[str], task: Task) -> list[tuple[int, str]]:
    """Confident learning on out-of-fold chances: (row, the answer it looks like)."""
    counts = Counter(answers)
    if len(counts) < 2 or len(rows) < 2 * FOLDS:
        return []
    values = [row.values for row in rows]
    chances = np.zeros((len(rows), len(task.classes)))
    folds = StratifiedKFold(min(FOLDS, max(2, min(counts.values()))), shuffle=True, random_state=SEED)
    for train, test in folds.split(values, answers):
        model = Trained(
            "random_forest",
            task.trained_kinds,
            [values[i] for i in train],
            [answers[i] for i in train],
            task.classes,
        )
        chances[test] = model.chances([values[i] for i in test])
    given = np.array([task.classes.index(a) for a in answers])
    usual = np.array(
        [chances[given == c, c].mean() if (given == c).any() else np.inf for c in range(len(task.classes))]
    )
    found = []
    for i, own in enumerate(given):
        others = [c for c in range(len(task.classes)) if c != own and chances[i, c] > usual[c]]
        if chances[i, own] < usual[own] and others:
            found.append((i, task.classes[max(others, key=lambda c: chances[i, c])]))
    return found


def clean(task: Task) -> tuple[list[Row], list[Any], list[Finding]]:
    """The rows to learn from, their answers, and what was found. Exam rows' answers are never read."""
    copied = exam_copy(task)
    kept: list[Row] = []
    answers: list[Any] = []
    removed: dict[Check, list] = {"missing_answer": [], "exact_copy": [], "also_in_exam": []}
    seen: set[tuple] = set()
    for row, answer in zip(task.rows, task.answers, strict=True):
        note = (row, None, answer, None)
        identity = (key(row.values, task.kinds), answer)
        if answer is None:
            removed["missing_answer"].append(note)
        elif identity in seen:
            removed["exact_copy"].append(note)
        elif copied(row.values, answer):
            removed["also_in_exam"].append(note)
        else:
            seen.add(identity)
            kept.append(row)
            answers.append(answer)
    findings = [finding(check, "removed", notes) for check, notes in removed.items() if notes]

    flagged: dict[Check, list] = {
        "near_copy": [
            (kept[i], None, answers[i], None) for i in near_copies(kept, answers, task.trained_kinds)
        ]
    }
    far = []
    for name, kind in task.trained_kinds.items():
        if kind != "numeric" or not kept:
            continue
        values = np.array([np.nan if (c := plain(r.values.get(name), kind)) is None else c for r in kept])
        if not np.isfinite(values).any():
            continue
        low, high = np.nanpercentile(values, [25, 75])
        reach = FAR_OUT_IQRS * (high - low)
        if reach > 0:
            far += [(i, name) for i in np.flatnonzero((values < low - reach) | (values > high + reach))]
    first_column = dict(reversed(far))
    flagged["far_out_number"] = [
        (kept[i], name, answers[i], None) for i, name in sorted(first_column.items())
    ]
    if not task.numeric:
        counts = Counter(answers)
        flagged["rare_problem"] = [
            (row, None, answer, None)
            for row, answer in zip(kept, answers, strict=True)
            if counts[answer] < RARE_ROWS
        ]
        flagged["doubtful_answer"] = [
            (kept[i], None, answers[i], other) for i, other in doubtful(kept, answers, task)
        ]
    findings += [finding(check, "flagged", notes) for check, notes in flagged.items() if notes]
    return kept, answers, findings
