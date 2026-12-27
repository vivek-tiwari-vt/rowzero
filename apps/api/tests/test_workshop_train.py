"""Checks, the pick and the exam, on the real worker's CPU fallback engine."""

import json
import random
from collections import Counter

import httpx
import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from sklearn.metrics import f1_score

from app.schemas.gpu import FitPredictRequest
from app.services.gpu_client import GpuClient, Tier, WorkerRejected
from app.services.workshop import checks
from app.services.workshop.checks import FamilyResult, fit_model, helps_in_round, pick, summed, train_job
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
from server import create_app as create_worker_app
from tests.conftest import Api
from tests.test_workshop_rows import KINDS, make_pool, pool_of, separable
from worker import Worker


def crossed(count: int, seed: int = 0) -> list[tuple[dict, str]]:
    """Bad when a large amount is red or a small one is blue: no single column tells."""
    rng = random.Random(seed)
    rows = []
    for i in range(count):
        large, blue = i % 2, i // 2 % 2
        values = {"amount": 1000 * large + rng.randint(0, 40) + i / 1000, "colour": "blue" if blue else "red"}
        rows.append((values, "bad" if large != blue else "fine"))
    return rows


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
    assert {f.family for f in result.families} >= {"stand_in", "blend", "logistic"}
    assert result.map and len(result.map) <= 300
    blend = next(f for f in result.families if f.family == "blend")
    assert blend.with_made_up is not None
    assert result.made_up.used == result.uses_made_up == result.recipe["made_up"]
    assert result.check.value == (
        result.made_up.score_with if result.uses_made_up else result.made_up.score_without
    )

    task = prepare(pool, "problem", pool.policy.target_column)
    again = await refitted(task, result, api.app.state.gpu)
    assert fingerprint(answered(task, again)) == result.fingerprint


def test_a_positive_average_alone_cannot_justify_made_up_rows() -> None:
    classes = ["fine", "bad"]
    truth = ["fine"] * 20 + ["bad"] * 5
    baseline = ["fine"] * 10 + ["bad"] * 15
    gains = [5.0] * 5
    assert helps_in_round(classes, truth, baseline, truth, gains)
    assert not helps_in_round(classes, truth, baseline, truth, [0.1] * 5)
    assert not helps_in_round(classes, truth, baseline, truth, [50, 0, 0, 0, 0])
    assert not helps_in_round(classes, truth[1:], baseline[1:], truth[1:], gains)
    sparse = ["fine", *truth[:-1]]
    assert not helps_in_round(classes, sparse, baseline, sparse, gains)
    assert not helps_in_round([*classes, "missing"], truth, baseline, truth, gains)
    # A better overall score cannot pay for missing a case in a rare class.
    assert not helps_in_round(classes, truth, baseline, [*truth[:-1], "fine"], gains)


def test_numeric_gains_must_also_reduce_the_total_miss() -> None:
    truth = [0.0] * 25
    baseline = [1.0] * 25
    assert helps_in_round([], truth, baseline, truth, [5.0] * 5)
    assert not helps_in_round([], truth, baseline, [30.0, *truth[1:]], [5, 5, 5, 5, 0])


@pytest.mark.parametrize("both_rounds", [True, False])
async def test_every_round_must_improve_including_for_blends(
    gpu: GpuClient, monkeypatch: pytest.MonkeyPatch, both_rounds: bool
) -> None:
    # A controlled predictor gets the first augmented round right. The real-only one always says fine.
    attempts = Counter()

    async def build(family, task, gpu, rows, answers):
        extra = len(rows) > 24  # 30 rows, 24 per training fold
        attempts[family] += int(extra)
        succeeds = extra and (both_rounds or attempts[family] <= 5)

        class Predictor:
            async def answers(self, ask):
                return np.array([[0, 1] if succeeds and row["colour"] == "blue" else [1, 0] for row in ask])

        return Predictor()

    monkeypatch.setattr(checks, "build", build)
    result = await train_job(make_pool(separable(30)), "problem", "problem", gpu)
    assert any(f.family == "blend" for f in result.families)
    for family in result.families:
        assert family.with_made_up.value > family.without_made_up.value
        assert family.uses_made_up is both_rounds
        assert family.check == (family.with_made_up if both_rounds else family.without_made_up)
    assert result.recipe["made_up"] is result.made_up.used is both_rounds
    assert result.training_rows == 30 + (result.made_up.rows if both_rounds else 0)


async def test_the_pick_never_looks_at_the_exam_answers(gpu: GpuClient) -> None:
    """Trees can learn this pattern and a straight line cannot. The exam is then rewritten so that only
    the straight line would pass it: a pick that looked would change."""
    learn, exam = crossed(48), crossed(20, seed=1)
    asked = [values for values, _ in exam]
    honest = await train_job(make_pool(learn, exam), "problem", "problem", gpu)
    # The very straight line the run fitted, so it would score 100 on the rewritten exam.
    task = prepare(make_pool(learn, exam), "problem", "problem")
    [line] = [f for f in honest.families if f.family == "logistic"]
    recipe = honest.recipe | {"family": "logistic", "made_up": line.uses_made_up}
    model = await fit_model(task, honest.rows, honest.answers, recipe, gpu)
    lines_answers = answered(task, await model.answers(asked))
    planted = await train_job(
        make_pool(learn, list(zip(asked, lines_answers, strict=True))), "problem", "problem", gpu
    )
    assert honest.family != "logistic" and planted.exam.score < 100
    assert planted.recipe == honest.recipe
    assert [f.check for f in planted.families] == [f.check for f in honest.families]


async def test_old_recipes_keep_their_original_training_inputs(gpu: GpuClient) -> None:
    rows = [({"amount": i, "colour": "a"}, "fine" if i < 15 else "bad") for i in range(30)]
    task = prepare(make_pool(rows), "problem", "problem")
    recipe = {"family": "stand_in", "made_up": True, "most": 5, "classes": task.classes}
    old = await fit_model(task, task.rows, task.answers, recipe, gpu)
    current = await fit_model(task, task.rows, task.answers, recipe | {"distinct": True}, gpu)
    assert len(old.rows) == 40
    assert len(current.rows) == 30


class Seen(httpx.AsyncBaseTransport):
    """The real worker, with what it was asked to learn from noted; `fails` makes /fit-predict time out."""

    def __init__(self, worker: Worker, fails: bool = False) -> None:
        self.inner = httpx.ASGITransport(app=create_worker_app(worker))
        self.fails = fails
        self.requests: list[dict] = []

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/fit-predict":
            if self.fails:
                raise httpx.ReadTimeout("slow", request=request)
            self.requests.append(json.loads(request.content))
        return await self.inner.handle_async_request(request)


def seen_tier(name: str, transport: Seen) -> Tier:
    return Tier(name, httpx.AsyncClient(transport=transport, base_url=f"http://{name}"))


async def test_no_fold_learns_from_a_row_made_from_the_rows_it_is_tested_on(worker: Worker) -> None:
    seen = Seen(worker)
    gpu = GpuClient([seen_tier("primary", seen)], score_timeout_s=3.0)
    # A name of its own marks each row; a made-up row carries the name of the row it was made from.
    rows = [({**values, "tag": f"row{i}"}, label) for i, (values, label) in enumerate(separable(30))]
    await train_job(make_pool(rows, rows[:0], KINDS | {"tag": "categorical"}), "problem", "problem", gpu)
    assert max(len(r["rows"]) for r in seen.requests) > len(rows)
    for request in seen.requests:
        assert not {r["tag"] for r in request["rows"]} & {r["tag"] for r in request["ask"]}


async def test_a_workshop_check_that_fails_does_not_move_live_orders(worker: Worker) -> None:
    tiers = [seen_tier("primary", Seen(worker, fails=True)), seen_tier("second", Seen(worker))]
    gpu = GpuClient(tiers, score_timeout_s=3.0)
    request = FitPredictRequest(
        task="classification",
        column_kinds={"a": "numeric"},
        rows=[{"a": 1}, {"a": 2}],
        answers=["x", "y"],
        ask=[{"a": 1}],
    )
    _, answered_by = await gpu.fit_predict(request)
    assert answered_by == "second" and tiers[0].down_until == 0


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


async def test_a_number_column_is_learned_without_reading_itself(worker: Worker) -> None:
    seen = Seen(worker)
    gpu = GpuClient([seen_tier("primary", seen)], score_timeout_s=3.0)
    pool = make_pool(separable(40), separable(12, seed=2))
    result = await train_job(pool, "column", "amount", gpu)
    assert result.exam.average_miss is not None and result.verdict is None
    low, high = result.recipe["miss"]
    assert low <= high and result.check.value > 80
    assert "amount" not in prepare(pool, "column", "amount").kinds
    for request in seen.requests:
        assert "amount" not in request["column_kinds"]
        assert not any("amount" in row for row in request["rows"] + request["ask"])


async def test_a_column_model_is_fitted_again_after_the_values_have_changed(gpu: GpuClient) -> None:
    def rows(colours: list[str], count: int) -> list[tuple[dict, str]]:
        return [
            ({"amount": 100 * (i % len(colours)) + i, "colour": colours[i % len(colours)]}, "fine")
            for i in range(count)
        ]

    first = make_pool(rows(["azure", "blue", "red"], 42), rows(["azure", "blue", "red"], 9))
    result = await train_job(first, "column", "colour", gpu)
    assert {point.problem for point in result.map} <= {"azure", "blue", "red"}

    exam = rows(["azure", "blue", "red"], 9)
    later = make_pool(rows([f"new{i}" for i in range(12)], 36), exam)
    for family in (result.family, "random_forest", "nvidia_tabular"):
        recipe = json.loads(json.dumps(result.recipe)) | {"family": family}
        task = prepare(later, "column", "colour")
        model = await fit_model(task, result.rows, result.answers, recipe, gpu)
        said = answered(task, await model.answers([values for values, _ in exam]))
        assert set(said) <= {"azure", "blue", "red"}
        if family == result.family:
            assert fingerprint(said) == result.fingerprint
    with pytest.raises(Rejected, match="at most 10"):
        await train_job(later, "column", "colour", gpu)


async def test_the_amount_is_learned_and_examined_on_a_seeded_business(api: Api) -> None:
    pool = await pool_of(api, "supply_chain_tariff")
    result = await train_job(pool, "amount", pool.policy.regression_column, api.app.state.gpu)
    assert result.exam.rows == 150 and result.verdict is not None
    assert {row.origin for row in result.rows} == {"example", "known_outcome"}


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


def test_simplicity_never_favours_made_up_rows_over_an_equal_or_better_real_fit() -> None:
    simpler = FamilyResult("logistic", summed([85]), summed([90]), uses_made_up=True)
    for score in (90, 90.5):
        real = FamilyResult("boosted_trees", summed([score]), None)
        assert pick([simpler, real]) is real
    assert pick([simpler, FamilyResult("boosted_trees", summed([88]), None)]) is simpler


@settings(deadline=None)
@given(pairs=st.lists(st.tuples(st.sampled_from("abc"), st.sampled_from("abcd")), min_size=1, max_size=30))
def test_the_resampled_score_is_scikit_learns_macro_f1(pairs) -> None:
    truth, said = [t for t, _ in pairs], [s for _, s in pairs]
    [ours] = resampled_scores(truth, said, np.arange(len(pairs))[None, :], numeric=False)
    theirs = f1_score(truth, said, labels=sorted(set(truth)), average="macro", zero_division=0)
    assert ours == pytest.approx(100 * theirs)


def test_the_verdict_and_when_a_run_may_finish_alone() -> None:
    truth = ["a", "b"] * 30
    wrong = ["a"] * 60
    better = verdict(truth, truth, wrong, numeric=False)
    assert better.outcome == "better" and better.lost_problems == [] and finish_alone(better)
    same = verdict(truth, truth, truth, numeric=False)
    assert same.outcome == "same" and same.chance_better == 0 and not finish_alone(same)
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


def test_one_row_of_difference_is_not_enough_to_call_a_model_better_or_worse() -> None:
    truth = ["a", "b", "c", "d"] * 38
    almost = ["b", *truth[1:]]
    assert verdict(truth, truth, almost, numeric=False).outcome == "same"
    assert verdict(truth, almost, truth, numeric=False).outcome == "same"
    amounts = [float(i) for i in range(150)]
    off = [amounts[0] + 0.1, *amounts[1:]]
    assert verdict(amounts, amounts, off, numeric=True).outcome == "same"
    assert verdict(amounts, off, amounts, numeric=True).outcome == "same"


async def test_near_the_row_limit_one_batch_of_made_up_rows_is_trained_on_and_reported(
    worker: Worker,
) -> None:
    seen = Seen(worker)
    gpu = GpuClient([seen_tier("primary", seen)], score_timeout_s=3.0)
    result = await train_job(make_pool(separable(390)), "problem", "problem", gpu)
    assert result.made_up.rows == 10
    added = 10 if result.uses_made_up else 0
    assert result.training_rows == len(result.rows) + added == 390 + added
    assert sum(point.origin == "made_up" for point in result.map) <= added
    # Every fold made the same five per problem, on top of its own 312 rows.
    assert {len(r["rows"]) for r in seen.requests} == {312, 322}
