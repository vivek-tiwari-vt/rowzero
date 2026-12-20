import numpy as np
import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from adapters.ood_sentinel import ENTROPY_WEIGHT, NUMERIC_WEIGHT, OodSentinel
from conftest import SLUGS, bundle_for, rows_of
from contracts import GPUBatchScoreRequest, GPUContextBundle

NORMAL_CEILING = 0.55
OOD_THRESHOLD = 0.78
SIGMAS = 10


def cluster_payload(per_class: int = 60) -> dict:
    rng = np.random.default_rng(11)
    anchors = [
        {
            "row_data": {f"f{index}": float(center + rng.normal()) for index in range(6)},
            "label": label,
        }
        for label, center in (("calm", 0.0), ("alarm", 12.0))
        for _ in range(per_class)
    ]
    return {
        "workspace_id": "clusters",
        "policy_version": 1,
        "task_type": "classification",
        "target_column": "label",
        "natural_language_policy": "",
        "column_descriptions": {},
        "class_descriptions": {"calm": "around 0", "alarm": "around 12"},
        "safe_classes": ["calm"],
        "column_kinds": {f"f{index}": "numeric" for index in range(6)},
        "anchors": anchors,
    }


def ten_sigma(rows: list[dict], bundle: GPUContextBundle) -> list[dict]:
    """Every numeric feature moved 10 standard deviations above the anchors' median."""
    anchors = pd.DataFrame([anchor.row_data for anchor in bundle.anchors])
    shifted = {
        column: float(anchors[column].median() + SIGMAS * max(anchors[column].std(ddof=0), 1e-9))
        for column, kind in bundle.column_kinds.items()
        if kind == "numeric"
    }
    return [row | shifted for row in rows]


def ood_scores(worker, workspace_id: str, rows: list[dict]) -> np.ndarray:
    scores = []
    for start in range(0, len(rows), 128):
        batch = GPUBatchScoreRequest(workspace_id=workspace_id, rows=rows[start : start + 128])
        scores += [row.ood_score for row in worker.score(batch).scores]
    return np.array(scores)


def test_in_distribution_rows_stay_low_and_ten_sigma_rows_are_flagged(worker):
    """Scored with the engine's own probabilities, on rows drawn like the anchors."""
    payload = cluster_payload()
    bundle = GPUContextBundle.model_validate(payload)
    worker.sync(bundle)
    rng = np.random.default_rng(12)
    normal = [{f"f{index}": float(rng.normal()) for index in range(6)} for _ in range(100)]

    assert ood_scores(worker, "clusters", normal).max() < NORMAL_CEILING
    assert ood_scores(worker, "clusters", ten_sigma(normal, bundle)).min() >= OOD_THRESHOLD


@pytest.mark.parametrize("slug", SLUGS)
def test_seed_workspaces_flag_ten_sigma_rows_and_not_their_own_validation_rows(worker, slug):
    bundle = bundle_for(slug)
    worker.sync(bundle)
    rows = rows_of(slug, "validation")
    normal = ood_scores(worker, slug, rows)
    far = ood_scores(worker, slug, ten_sigma(rows, bundle))

    assert normal.max() < OOD_THRESHOLD
    assert np.median(normal) < NORMAL_CEILING
    assert far.min() >= OOD_THRESHOLD


def test_score_is_the_weighted_sum_of_distance_and_entropy():
    sentinel = OodSentinel(pd.DataFrame({"a": [0.0, 1.0, 2.0, 3.0, 4.0]}))
    at_median = pd.DataFrame({"a": [2.0]})
    far = pd.DataFrame({"a": [1e6]})
    certain = np.array([[1.0, 0.0]])
    unsure = np.array([[0.5, 0.5]])

    assert sentinel.score(at_median, certain)[0] == pytest.approx(0.0, abs=1e-6)
    assert sentinel.score(at_median, unsure)[0] == pytest.approx(ENTROPY_WEIGHT)
    assert sentinel.score(far, unsure)[0] == pytest.approx(1.0)


def test_a_far_row_the_model_is_certain_about_stays_under_the_threshold():
    """Known limit of spec §3.2: distance alone contributes at most 0.65, so it cannot reach 0.78."""
    sentinel = OodSentinel(pd.DataFrame({"a": [0.0, 1.0, 2.0, 3.0, 4.0]}))
    score = sentinel.score(pd.DataFrame({"a": [1e6]}), np.array([[1.0, 0.0]]))[0]
    assert score == pytest.approx(NUMERIC_WEIGHT)
    assert score < OOD_THRESHOLD


def test_entropy_is_normalised_by_the_number_of_classes():
    entropy = OodSentinel.normalised_entropy
    assert entropy(np.full((1, 7), 1 / 7))[0] == pytest.approx(1.0)
    assert entropy(np.array([[0.0, 1.0, 0.0]]))[0] == pytest.approx(0.0, abs=1e-6)
    assert entropy(np.array([[1.0]]))[0] == 0.0


def test_column_with_no_spread_among_anchors_does_not_explode():
    sentinel = OodSentinel(pd.DataFrame({"hold_mins": [0, 0, 0, 0, 0, 0, 0, 60], "flat": [5] * 8}))
    one_step = pd.DataFrame({"hold_mins": [15], "flat": [6]})
    assert sentinel.numeric_distance(one_step)[0] < 0.25


def test_blank_text_and_missing_numbers_count_as_no_distance():
    sentinel = OodSentinel(pd.DataFrame({"a": [0.0, 1.0, 2.0], "b": [10.0, 11.0, 12.0]}))
    rows = pd.DataFrame({"a": [None, "n/a"], "c": [1, 2]})
    assert sentinel.numeric_distance(rows).tolist() == [0.0, 0.0]


def test_workspace_without_numeric_columns_uses_entropy_only():
    sentinel = OodSentinel(pd.DataFrame(index=range(4)))
    assert sentinel.score(pd.DataFrame(index=range(1)), np.array([[0.5, 0.5]]))[0] == pytest.approx(
        ENTROPY_WEIGHT
    )


finite = st.floats(-1e12, 1e12, allow_nan=False)


@settings(max_examples=200, deadline=None)
@given(
    anchors=st.lists(st.tuples(finite, finite), min_size=2, max_size=20),
    rows=st.lists(st.tuples(st.one_of(st.none(), finite), finite), min_size=1, max_size=10),
    lean=st.floats(0.0, 1.0),
)
def test_score_is_always_between_zero_and_one(anchors, rows, lean):
    sentinel = OodSentinel(pd.DataFrame(anchors, columns=["a", "b"]))
    probabilities = np.tile([lean, 1.0 - lean], (len(rows), 1))
    scores = sentinel.score(pd.DataFrame(rows, columns=["a", "b"]), probabilities)
    assert np.all(np.isfinite(scores))
    assert np.all((scores >= 0.0) & (scores <= 1.0))
