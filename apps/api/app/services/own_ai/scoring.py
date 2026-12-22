"""Scores on the sealed exam, their 95% range and the words "better", "worse" or "same" (spec 9.7).

The Arena's `macro_f1` is tied to the GPU worker, so only its definition is kept here: the classes are
the true ones, and an answer outside them is wrong for its true class. `referee.py` recomputes all of
this on its own and must not import it.
"""

from collections.abc import Mapping
from typing import Literal

import numpy as np

from app.schemas.own_ai import OwnExam
from app.schemas.workshop import Outcome

RESAMPLES = 2000
SEED = 20261221
Vote = Literal["new", "start", "neither"]
"""Which answer the second AI preferred in both orders."""


def _draws(rows: int) -> np.ndarray:
    return np.random.default_rng(SEED).integers(0, rows, (RESAMPLES, rows))


def _f1_by_class(
    truth: Mapping[str, str], predicted: Mapping[str, str | None], draws: np.ndarray
) -> tuple[list[str], np.ndarray, np.ndarray]:
    """The true classes, F1 per class in each draw, and whether the draw held that class."""
    ids = sorted(truth)
    labels = sorted(set(truth.values()))
    true = np.array([truth[i] for i in ids], dtype=object)
    said = np.array([predicted.get(i) for i in ids], dtype=object)
    scores = np.zeros((len(labels), len(draws)))
    held = np.zeros((len(labels), len(draws)), dtype=bool)
    for k, label in enumerate(labels):
        is_true, is_said = true == label, said == label
        hits = (is_true & is_said)[draws].sum(1)
        actual = is_true[draws].sum(1)
        total = actual + is_said[draws].sum(1)
        scores[k] = np.divide(2 * hits, total, out=np.zeros(len(draws)), where=total > 0)
        held[k] = actual > 0
    return labels, scores, held


def macro_by_draw(truth: Mapping, predicted: Mapping, draws: np.ndarray) -> np.ndarray:
    """Macro-F1 x 100 of each draw (a row of row numbers), over the true classes that draw holds."""
    _, scores, held = _f1_by_class(truth, predicted, draws)
    return 100 * (scores * held).sum(0) / held.sum(0)


def _whole(truth: Mapping[str, str]) -> np.ndarray:
    return np.arange(len(truth))[None, :]


def _interval(values: np.ndarray) -> tuple[float, float]:
    low, high = np.percentile(values, [2.5, 97.5])
    return float(low), float(high)


def _outcome(differences: np.ndarray) -> Outcome:
    low, high = _interval(differences)
    return "better" if low > 1e-9 else "worse" if high < -1e-9 else "same"


def macro_f1(truth: Mapping[str, str], predicted: Mapping[str, str | None]) -> float:
    """Macro-F1 x 100. `truth` is row id to answer; a missing or None prediction is wrong."""
    return float(macro_by_draw(truth, predicted, _whole(truth))[0])


def score_range(truth: Mapping[str, str], predicted: Mapping[str, str | None]) -> tuple[float, float]:
    """95% range of the macro-F1, from resamples of the exam rows."""
    return _interval(macro_by_draw(truth, predicted, _draws(len(truth))))


def verdict(
    truth: Mapping[str, str], before: Mapping[str, str | None], after: Mapping[str, str | None]
) -> Outcome:
    """Paired: both are scored on the same resampled rows. "same" means too close to tell."""
    draws = _draws(len(truth))
    return _outcome(macro_by_draw(truth, after, draws) - macro_by_draw(truth, before, draws))


def off_list_share(
    truth: Mapping[str, str], predicted: Mapping[str, str | None], answers: list[str]
) -> float:
    return sum(predicted.get(i) not in answers for i in truth) / len(truth)


def by_answer(truth: Mapping[str, str], predicted: Mapping[str, str | None]) -> dict[str, float]:
    labels, scores, _ = _f1_by_class(truth, predicted, _whole(truth))
    return {label: float(100 * scores[k, 0]) for k, label in enumerate(labels)}


def grade_sort(
    truth: Mapping[str, str],
    before: Mapping[str, str | None] | None,
    after: Mapping[str, str | None],
    answers: list[str],
) -> OwnExam:
    """A "sort" model on the exam. Without a `before` there is nothing to call it better than."""
    low, high = score_range(truth, after)
    return OwnExam(
        rows=len(truth),
        before=None if before is None else macro_f1(truth, before),
        after=macro_f1(truth, after),
        low=low,
        high=high,
        outcome="same" if before is None else verdict(truth, before, after),
        off_list_before=None if before is None else off_list_share(truth, before, answers),
        off_list_after=off_list_share(truth, after, answers),
        by_answer=by_answer(truth, after),
    )


def grade_write(exam_ids: list[str], votes: Mapping[str, Vote]) -> OwnExam:
    """A "write" model: how often its answer was preferred to the untrained one's. No vote is "neither"."""
    cast = [votes.get(i, "neither") for i in sorted(exam_ids)]
    won = np.array([vote == "new" for vote in cast], dtype=float)
    lost = np.array([vote == "start" for vote in cast], dtype=float)
    draws = _draws(len(cast))
    low, high = _interval(100 * won[draws].mean(1))
    return OwnExam(
        rows=len(cast),
        before=None,
        after=float(100 * won.mean()),
        low=low,
        high=high,
        outcome=_outcome((won - lost)[draws].mean(1)),
        off_list_before=None,
        off_list_after=None,
        by_answer={},
    )
