import time

import pytest
from sklearn.metrics import f1_score

from app.services.own_ai import scoring

TRUTH = {f"r{i:03}": "abc"[i % 3] for i in range(240)}


def answering(wrong: int, said: str | None = None) -> dict[str, str | None]:
    """Right everywhere but on every `wrong`-th row."""
    return {i: said if n % wrong == 0 else a for n, (i, a) in enumerate(TRUTH.items())}


def test_macro_f1_is_scikit_learns_over_the_true_classes():
    predicted = answering(7) | {"r001": "zebra", "r002": None}
    ids = sorted(TRUTH)
    expected = 100 * f1_score(
        [TRUTH[i] for i in ids],
        [predicted[i] or "" for i in ids],
        labels=["a", "b", "c"],
        average="macro",
    )
    assert scoring.macro_f1(TRUTH, predicted) == pytest.approx(expected)
    assert scoring.macro_f1(TRUTH, TRUTH) == 100
    assert (
        scoring.off_list_share(TRUTH, predicted, ["a", "b", "c"])
        == sum(v not in ("a", "b", "c") for v in predicted.values()) / 240
    )


def test_range_and_verdict():
    poor, good = answering(3), answering(20)
    started = time.process_time()
    low, high = scoring.score_range(TRUTH, good)
    assert time.process_time() - started < 1
    assert low < scoring.macro_f1(TRUTH, good) < high
    assert scoring.verdict(TRUTH, poor, good) == "better"
    assert scoring.verdict(TRUTH, good, poor) == "worse"
    assert scoring.verdict(TRUTH, good, good) == "same"
    exam = scoring.grade_sort(TRUTH, poor, good, ["a", "b", "c"])
    assert exam.outcome == "better" and exam.off_list_after > 0 and set(exam.by_answer) == set("abc")


def test_written_answers():
    ids = sorted(TRUTH)
    votes = {i: "new" if n % 4 else "start" for n, i in enumerate(ids)}
    exam = scoring.grade_write(ids, votes)
    assert exam.after == 75 and exam.outcome == "better" and exam.low < 75 < exam.high
    assert scoring.grade_write(ids, {}).outcome == "same"
