import numpy as np
import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from pydantic import ValidationError

from adapters.tabular_foundation import sdm_available, select_engine
from conftest import HYBRID_SLUGS, SLUGS, bundle_for, load_template, rows_of
from contracts import (
    ENGINE_CPU,
    ENGINE_CUDA,
    ENGINE_FALLBACK,
    MAX_CLASSES,
    TLP_MAX_CLASSES,
    GPUBatchScoreRequest,
    GPUContextBundle,
)
from worker import TlpClassLimit

FAILOVER_BUDGET_MS = 3000
WHAT_IF_ROWS = 64


def synthetic_payload(class_count: int, per_class: int = 4) -> dict:
    """Well-separated clusters: class k sits around (10k, -10k) and has its own category."""
    rng = np.random.default_rng(7)
    classes = [f"class_{index}" for index in range(class_count)]
    anchors = []
    for index, name in enumerate(classes):
        for _ in range(per_class):
            anchors.append(
                {
                    "row_data": {
                        "x": float(10 * index + rng.normal()),
                        "y": float(-10 * index + rng.normal()),
                        "kind": f"kind_{index % 3}",
                    },
                    "label": name,
                }
            )
    return {
        "workspace_id": f"synthetic-{class_count}",
        "policy_version": 1,
        "task_type": "classification",
        "target_column": "label",
        "natural_language_policy": "Flag rows when x > 5.",
        "column_descriptions": {"x": "first", "y": "second", "kind": "category"},
        "class_descriptions": {name: f"cluster {name}" for name in classes},
        "safe_classes": [classes[0]],
        "column_kinds": {"x": "numeric", "y": "numeric", "kind": "categorical"},
        "anchors": anchors,
    }


def score(worker, workspace_id: str, rows: list[dict]):
    return worker.score(GPUBatchScoreRequest(workspace_id=workspace_id, rows=rows))


def as_matrix(response) -> np.ndarray:
    return np.array([list(row.class_probabilities.values()) for row in response.scores])


@pytest.mark.parametrize("class_count", [2, 5, TLP_MAX_CLASSES, MAX_CLASSES])
def test_class_payloads_give_valid_probabilities(worker, class_count):
    payload = synthetic_payload(class_count)
    bundle = GPUContextBundle.model_validate(payload)
    if worker.engine.label == ENGINE_CUDA and class_count > TLP_MAX_CLASSES:
        with pytest.raises(TlpClassLimit):
            worker.sync(bundle)
        return
    worker.sync(bundle)
    rows = [anchor["row_data"] for anchor in payload["anchors"]]
    response = score(worker, bundle.workspace_id, rows)

    classes = list(bundle.class_descriptions)
    assert response.engine_used == worker.engine.label
    assert len(response.scores) == len(rows)
    for row in response.scores:
        assert list(row.class_probabilities) == classes
        assert sum(row.class_probabilities.values()) == pytest.approx(1.0, abs=1e-4)
        assert all(0.0 <= value <= 1.0 for value in row.class_probabilities.values())
        assert row.predicted_class == max(row.class_probabilities, key=row.class_probabilities.get)
        assert row.p_safe == pytest.approx(row.class_probabilities[classes[0]], abs=1e-9)
        assert row.quantiles is None
        assert 0.0 <= row.ood_score <= 1.0
    truth = [anchor["label"] for anchor in payload["anchors"]]
    assert [row.predicted_class for row in response.scores] == truth


def test_more_than_ten_classes_is_a_structured_validation_error():
    with pytest.raises(ValidationError) as caught:
        GPUContextBundle.model_validate(synthetic_payload(MAX_CLASSES + 1))
    message = str(caught.value)
    assert "11 classes were sent; the limit is 10" in message
    assert "other_review" in message


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"safe_classes": ["nope"]}, "safe_classes must be a subset"),
        ({"column_kinds": {"x": "numeric", "label": "categorical"}}, "must not be listed as feature columns"),
        ({"task_type": "hybrid"}, "needs a regression_column"),
        ({"class_descriptions": {"class_0": "only one", "class_9": "other"}}, "are not described classes"),
    ],
)
def test_inconsistent_bundles_are_rejected(change, expected):
    with pytest.raises(ValidationError, match=expected):
        GPUContextBundle.model_validate(synthetic_payload(2) | change)


def test_hybrid_bundle_needs_two_anchors_with_a_number():
    payload = synthetic_payload(2) | {"task_type": "hybrid", "regression_column": "delay"}
    with pytest.raises(ValidationError, match="at least 2 anchors need a numeric 'delay'"):
        GPUContextBundle.model_validate(payload)
    payload["anchors"][0]["row_data"]["delay"] = "soon"
    with pytest.raises(ValidationError, match="must be a number or absent"):
        GPUContextBundle.model_validate(payload)


def test_anchors_without_a_regression_value_still_teach_the_classes(worker):
    """An anchor promoted from the live stream has a label but no outcome value yet."""
    slug = "supply_chain_tariff"
    template = load_template(slug)
    payload = bundle_for(slug).model_dump()
    for anchor in payload["anchors"][::3]:
        del anchor["row_data"][template["regression_column"]]
    worker.sync(GPUContextBundle.model_validate(payload))
    response = score(worker, slug, rows_of(slug, "validation")[:8])
    for row in response.scores:
        assert row.quantiles["p10"] <= row.quantiles["p50"] <= row.quantiles["p90"]
        assert sum(row.class_probabilities.values()) == pytest.approx(1.0, abs=1e-4)


@pytest.mark.parametrize("slug", HYBRID_SLUGS)
def test_hybrid_workspaces_return_ordered_quantiles(worker, slug):
    worker.sync(bundle_for(slug))
    response = score(worker, slug, rows_of(slug, "validation"))
    for row in response.scores:
        assert row.quantiles["p10"] <= row.quantiles["p50"] <= row.quantiles["p90"]


def test_a_row_scores_the_same_alone_and_inside_a_batch(worker):
    slug = "fintech_checkout"
    worker.sync(bundle_for(slug))
    rows = rows_of(slug, "validation")
    batch = as_matrix(score(worker, slug, rows))
    for index in (0, 17, len(rows) - 1):
        alone = as_matrix(score(worker, slug, [rows[index]]))
        np.testing.assert_allclose(alone[0], batch[index], atol=1e-4)


def test_lever_sweep_of_one_row_matches_scoring_each_variant_alone(worker):
    """A what-if batch holds copies of one row; its column types must not be re-inferred from it."""
    slug = "fintech_checkout"
    template = load_template(slug)
    worker.sync(bundle_for(slug))
    base = rows_of(slug, "stream")[template["zero_day"]["stream_start"]]
    variants = [
        base | {lever["column"]: option["value"]}
        for lever in template["controllable_levers"]
        for option in lever["options"]
    ]
    sweep = as_matrix(score(worker, slug, variants))
    for index, variant in enumerate(variants):
        np.testing.assert_allclose(as_matrix(score(worker, slug, [variant]))[0], sweep[index], atol=1e-4)


def test_a_protective_lever_raises_p_safe_on_risky_rows(worker):
    """Delta-EV needs the lever columns to move the score; stronger authentication should help fraud rows."""
    slug = "fintech_checkout"
    template = load_template(slug)
    target = template["target_column"]
    worker.sync(bundle_for(slug))
    risky = [
        {key: value for key, value in row.items() if key != target}
        for row in template["stream"] + template["holdout"]
        if row[target] not in template["safe_classes"] and row["auth_challenge"] == "none"
    ][:128]
    assert len(risky) >= 50

    before = np.array([row.p_safe for row in score(worker, slug, risky).scores])
    challenged = [row | {"auth_challenge": "biometric_3ds"} for row in risky]
    after = np.array([row.p_safe for row in score(worker, slug, challenged).scores])

    assert np.mean(after > before) > 0.75
    assert (after - before).mean() > 0.02


def test_workspaces_with_different_classes_can_be_interleaved(worker):
    first, second = "fintech_checkout", "cnc_yield_guard"
    worker.sync(bundle_for(first))
    worker.sync(bundle_for(second))
    rows = {slug: rows_of(slug, "validation")[:8] for slug in (first, second)}

    before = score(worker, first, rows[first])
    other = score(worker, second, rows[second])
    after = score(worker, first, rows[first])

    assert set(before.scores[0].class_probabilities) == set(load_template(first)["classes"])
    assert set(other.scores[0].class_probabilities) == set(load_template(second)["classes"])
    np.testing.assert_allclose(as_matrix(after), as_matrix(before), atol=1e-6)


def test_same_bundle_gives_the_same_scores_after_a_refit(worker):
    slug = "saas_churn_guard"
    rows = rows_of(slug, "validation")[:8]
    worker.sync(bundle_for(slug))
    first = as_matrix(score(worker, slug, rows))
    worker.sync(bundle_for(slug))
    np.testing.assert_allclose(as_matrix(score(worker, slug, rows)), first, atol=1e-6)


def test_class_without_anchors_gets_probability_zero(worker):
    slug = "clinical_readmission"
    payload_classes = load_template(slug)["class_descriptions"] | {
        "never_seen": "No anchor row has this label."
    }
    synced = worker.sync(bundle_for(slug, class_descriptions=payload_classes))
    response = score(worker, slug, rows_of(slug, "validation")[:8])

    assert synced.unobserved_classes == ["never_seen"]
    assert response.unobserved_classes == ["never_seen"]
    for row in response.scores:
        assert row.class_probabilities["never_seen"] == 0.0
        assert sum(row.class_probabilities.values()) == pytest.approx(1.0, abs=1e-4)


def test_outcome_columns_in_a_scored_row_are_ignored(worker):
    slug = "supply_chain_tariff"
    template = load_template(slug)
    worker.sync(bundle_for(slug))
    rows = rows_of(slug, "validation")[:8]
    leaked = [row | {template["target_column"]: "x", template["regression_column"]: 9e9} for row in rows]
    np.testing.assert_allclose(
        as_matrix(score(worker, slug, leaked)), as_matrix(score(worker, slug, rows)), atol=1e-6
    )


def test_seed_workspaces_beat_the_majority_class_on_held_out_rows(worker):
    accuracy, majority = [], []
    for slug in SLUGS:
        template = load_template(slug)
        worker.sync(bundle_for(slug))
        truth = [row[template["target_column"]] for row in template["holdout"]]
        rows = rows_of(slug, "holdout")
        predicted = [
            row.predicted_class
            for start in range(0, len(rows), 128)
            for row in score(worker, slug, rows[start : start + 128]).scores
        ]
        accuracy.append(np.mean([guess == label for guess, label in zip(predicted, truth, strict=True)]))
        majority.append(max(truth.count(name) for name in template["classes"]) / len(truth))
    assert np.mean(accuracy) > np.mean(majority) + 0.05, (accuracy, majority)


def test_what_if_batch_fits_the_failover_budget(worker):
    slug = "nebius_gpu_finops"
    worker.sync(bundle_for(slug))
    rows = rows_of(slug, "validation")
    rows = (rows * 2)[:WHAT_IF_ROWS]
    score(worker, slug, rows[:1])
    response = score(worker, slug, rows)
    assert 0 < response.gpu_inference_ms < FAILOVER_BUDGET_MS
    if response.engine_used == ENGINE_FALLBACK:
        assert response.gpu_inference_ms < 100


messy_cell = st.one_of(
    st.none(),
    st.booleans(),
    st.integers(-(10**9), 10**9),
    st.floats(allow_nan=True, allow_infinity=False, width=32),
    st.text(max_size=12),
)


@settings(max_examples=25, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(
    rows=st.lists(
        st.dictionaries(
            st.sampled_from(["x", "y", "kind", "not_a_feature", "label"]), messy_cell, max_size=5
        ),
        min_size=1,
        max_size=6,
    )
)
def test_messy_rows_still_get_valid_scores(worker, rows):
    """Missing columns, extra columns, blanks and text where a number belongs must not break scoring."""
    bundle = GPUContextBundle.model_validate(synthetic_payload(3))
    if bundle.workspace_id not in worker.contexts:
        worker.sync(bundle)
    response = score(worker, bundle.workspace_id, rows)
    assert len(response.scores) == len(rows)
    for row in response.scores:
        assert sum(row.class_probabilities.values()) == pytest.approx(1.0, abs=1e-4)
        assert all(np.isfinite(value) for value in row.class_probabilities.values())
        assert 0.0 <= row.ood_score <= 1.0


def test_auto_backend_picks_the_best_tier_this_machine_has(engine):
    cuda = engine.label == ENGINE_CUDA
    if not cuda:
        assert engine.label == (ENGINE_CPU if sdm_available() else ENGINE_FALLBACK)
        assert engine.reads_policy_text is False
        assert engine.vram_mb() == 0.0


def test_cuda_backend_refuses_to_start_without_a_gpu(engine):
    if engine.label == ENGINE_CUDA:
        pytest.skip("this machine has a CUDA device")
    with pytest.raises(RuntimeError, match="set GPU_EXECUTION_BACKEND=auto"):
        select_engine("cuda")


def test_unknown_backend_name_is_rejected():
    with pytest.raises(ValueError, match="must be 'cuda' or 'auto'"):
        select_engine("mps")
