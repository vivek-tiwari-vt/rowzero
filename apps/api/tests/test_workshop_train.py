"""Checks, the pick and the exam, on the real worker's CPU fallback engine."""

import json
import random

import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from sklearn.metrics import f1_score

from app.schemas.gpu import FitPredictRequest
from app.services.gpu_client import GpuClient, WorkerRejected
from app.services.workshop.checks import FamilyResult, fit_model, pick, summed, train_job
from app.services.workshop.exam import (
    answered,
    fingerprint,
    finish_alone,
    resampled_scores,
    verdict,
)
from app.services.workshop.models import Trained
from app.services.workshop.pool import prepare
from app.services.workspaces import Rejected
from tests.conftest import Api
from tests.test_workshop_rows import make_pool, pool_of, separable


async def refitted(task, result, gpu):
    """The model fitted again from its recipe as a JSON column would hand it back, answering the exam rows."""
    stored = json.loads(json.dumps(result.recipe))
    model = await fit_model(task, result.rows, result.answers, stored, gpu)
    return await model.answers([row.masked_payload for row in task.pool.exam])


@pytest.mark.parametrize("slug", ["fintech_checkout", "clinical_readmission"])
async def test_the_picked_model_beats_always_guessing_the_commonest_problem(api: Api, slug: str) -> None:
    pool = await pool_of(api, slug)
    seen: list[tuple[int, int]] = []
    result = await train_job(
        pool,
        "problem",
        pool.policy.target_column,
        api.app.state.gpu,
        progress=lambda done, total, family, job: seen.append((done, total)),
    )
    assert result.exam.score >= result.exam.simple_guess + 20
    assert result.exam.rows == len(pool.exam) == len(result.exam_answers)
    assert result.exam.caught_usd > 0 and result.verdict is not None
    assert [done for done, _ in seen] == list(range(1, seen[-1][1] + 1))
    assert {f.family for f in result.families} >= {"nvidia_tabular", "blend", "logistic"}
    assert result.map and len(result.map) <= 300

    task = prepare(pool, "problem", pool.policy.target_column)
    again = await refitted(task, result, api.app.state.gpu)
    assert fingerprint(answered(task, again)) == result.fingerprint


async def test_the_pick_never_looks_at_the_exam_answers(gpu: GpuClient) -> None:
    exam = separable(20, seed=1)
    honest = await train_job(make_pool(separable(40), exam), "problem", "problem", gpu)
    flipped = [(values, "fine" if label == "bad" else "bad") for values, label in exam]
    other = await train_job(make_pool(separable(40), flipped), "problem", "problem", gpu)
    assert other.recipe == honest.recipe and other.check == honest.check
    assert [f.check for f in other.families] == [f.check for f in honest.families]
    assert other.exam.score < honest.exam.score


async def test_numbers_only_and_names_only_tables_work(gpu: GpuClient) -> None:
    rng = random.Random(0)
    numbers = [({"amount": rng.random() + i % 2}, ["fine", "bad"][i % 2]) for i in range(30)]
    names = []
    for i in range(60):
        values = {"colour": "abcdefgh"[rng.randrange(4) + 4 * (i % 2)], "shape": "stuvwxyz"[rng.randrange(8)]}
        names.append((values, ["fine", "bad"][i % 2]))
    two_names = {"colour": "categorical", "shape": "categorical"}
    for rows, kinds in ((numbers, {"amount": "numeric"}), (names, two_names)):
        result = await train_job(make_pool(rows, rows[:0], kinds), "problem", "problem", gpu)
        assert result.check.value > 60 and result.exam is None


async def test_a_number_column_is_learned_without_reading_itself(gpu: GpuClient) -> None:
    pool = make_pool(separable(40), separable(12, seed=2))
    result = await train_job(pool, "column", "amount", gpu)
    assert result.exam.average_miss is not None and result.verdict is None
    low, high = result.recipe["miss"]
    assert low <= high and result.check.value > 80


async def test_a_new_kind_detector_is_checked_by_hiding_problems(gpu: GpuClient) -> None:
    pool = make_pool(separable(40), separable(12, seed=2))
    result = await train_job(pool, "new_kind", "problem", gpu)
    assert result.check.value > 90 and result.exam is None and "line" in result.recipe
    again = await refitted(prepare(pool, "new_kind", "problem"), result, gpu)
    assert fingerprint(again.tolist()) == result.fingerprint != fingerprint([])


async def test_eight_rows_are_refused_in_plain_words(gpu: GpuClient) -> None:
    with pytest.raises(Rejected, match="at least 12"):
        await train_job(make_pool(separable(8)), "problem", "problem", gpu)


async def test_a_problem_with_one_row_does_not_stop_the_checks(gpu: GpuClient) -> None:
    rows = [*[(values, "fine") for values, _ in separable(20)], ({"amount": 5000, "colour": "blue"}, "bad")]
    result = await train_job(make_pool(rows), "problem", "problem", gpu)
    assert {f.family for f in result.families} >= {"boosted_trees"}


def test_xgboost_copes_with_a_class_it_never_saw() -> None:
    rows = [{"amount": i} for i in range(20)]
    model = Trained("boosted_trees", {"amount": "numeric"}, rows, ["a"] * 10 + ["c"] * 10, ["a", "b", "c"])
    chances = model.chances(rows)
    assert np.allclose(chances.sum(axis=1), 1) and not chances[:, 1].any()


def test_the_simpler_family_wins_within_one_point() -> None:
    def result(family, value):
        return FamilyResult(family, summed([value]), None)

    assert pick([result("boosted_trees", 80.9), result("logistic", 80)]).family == "logistic"
    assert pick([result("boosted_trees", 81.1), result("logistic", 80)]).family == "boosted_trees"


@settings(deadline=None)
@given(pairs=st.lists(st.tuples(st.sampled_from("abc"), st.sampled_from("abcd")), min_size=1, max_size=30))
def test_the_resampled_score_is_scikit_learns_macro_f1(pairs) -> None:
    truth, said = [t for t, _ in pairs], [s for _, s in pairs]
    [ours] = resampled_scores(truth, said, np.arange(len(pairs))[None, :], numeric=False)
    theirs = f1_score(truth, said, labels=sorted(set(truth)), average="macro", zero_division=0)
    assert ours == pytest.approx(theirs)


def test_the_verdict_and_when_a_run_may_finish_alone() -> None:
    truth = ["a", "b"] * 30
    wrong = ["a"] * 60
    better = verdict(truth, truth, wrong, numeric=False)
    assert better.outcome == "better" and better.lost_problems == [] and finish_alone(better)
    same = verdict(truth, truth, truth, numeric=False)
    assert same.outcome == "same" and same.chance_better == 0.5 and not finish_alone(same)
    worse = verdict(truth, wrong, truth, numeric=False)
    assert worse.outcome == "worse" and worse.lost_problems == ["b"]
    assert not finish_alone(better.model_copy(update={"lost_problems": ["b"]}))
    assert not finish_alone(None)
    assert verdict([1.0] * 20, [1.0] * 20, [3.0] * 20, numeric=True).outcome == "better"


async def test_a_request_the_worker_refuses_is_a_rejection(gpu: GpuClient) -> None:
    request = FitPredictRequest(
        task="classification", column_kinds={"a": "numeric"}, rows=[{"a": 1}], answers=["x"], ask=[{"a": 1}]
    )
    with pytest.raises(WorkerRejected):
        await gpu.fit_predict(request)
