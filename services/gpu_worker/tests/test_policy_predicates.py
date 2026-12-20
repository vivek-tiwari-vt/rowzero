import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from adapters.context import ScoringContext, typed
from adapters.policy_predicates import PREFIX, Predicate, parse_policy, predicate_columns
from conftest import SLUGS, bundle_for, load_template, rows_of
from contracts import GPUBatchScoreRequest

EXPECTED = {
    "fintech_checkout": [
        "sku_category==digital_gift_card",
        "sku_category==crypto_voucher",
        "ip_billing_distance_km>350",
        "cards_attempted_24h>=3",
        "account_tier==enterprise",
    ],
    "supply_chain_tariff": [
        "hs_tariff_code==HS-3002-BIO",
        "hs_tariff_code==HS-0709-AGRI",
        "entry_hub==EWR",
        "entry_hub==RTM",
        "port_vessel_queue>12",
        "cold_chain_margin_hrs<18",
    ],
    "clinical_readmission": [
        "primary_dx_group==heart_failure",
        "primary_dx_group==aki_renal",
        "med_added_count>=3",
        "bnp_discharge>450",
        "discharge_nurse_note mentions diuretic confusion",
        "discharge_nurse_note mentions language barrier",
        "discharge_nurse_note mentions lack of ride to pharmacy",
    ],
    "saas_churn_guard": [
        "full_export_events_7d>=2",
        "api_5xx_rate_pct>1.2",
        "csm_ticket_digest mentions competitor evaluation",
    ],
    "nebius_gpu_finops": [
        "workload_kind==lora_ablation",
        "workload_kind==batch_eval_sweep",
        "checkpoint_interval_mins<=20",
        "deadline_slack_hrs>=3",
        "gpu_sku==H100_80GB",
        "gpu_sku==L40S_48GB",
        "scheduler_sla_note mentions customer-facing realtime SLA",
    ],
    "cnc_yield_guard": [
        "alloy_batch_code==AL-7075-K9",
        "tool_wear_cycles>360",
        "spindle_vibration_rms>2.4",
        "shift_log_note mentions high-frequency whine",
    ],
}


def parsed(slug: str, policy: str | None = None) -> ScoringContext:
    overrides = {} if policy is None else {"natural_language_policy": policy}
    return ScoringContext.build(bundle_for(slug, **overrides), with_predicates=True)


@pytest.mark.parametrize("slug", SLUGS)
def test_default_policies_parse_into_the_expected_predicates(slug):
    context = parsed(slug)
    assert sorted(predicate.name for predicate in context.predicates) == sorted(
        PREFIX + name for name in EXPECTED[slug]
    )


def test_clauses_without_a_checkable_part_are_reported():
    assert (
        parsed("saas_churn_guard").clauses_not_applied[0] == "Do not false-alarm on normal holiday seat dips"
    )
    assert parsed("cnc_yield_guard").clauses_not_applied == ["reduce feed rate or swap tool before scrap."]


def test_policy_columns_replace_free_text_for_engines_that_cannot_read():
    context = parsed("clinical_readmission")
    assert "discharge_nurse_note" not in context.features
    policy_columns = [column for column in context.features if column.startswith(PREFIX)]
    assert len(policy_columns) == len(EXPECTED["clinical_readmission"])
    assert set(context.features[policy_columns].stack().unique()) <= {"0", "1"}
    assert all(context.kinds[column] == "categorical" for column in policy_columns)


def test_engines_that_read_text_get_the_raw_columns():
    bundle = bundle_for("clinical_readmission")
    context = ScoringContext.build(bundle, with_predicates=False)
    assert list(context.features.columns) == list(bundle.column_kinds)
    assert context.predicates == []


@pytest.mark.parametrize(
    ("phrase", "name"),
    [
        ("cards_attempted_24h exceeds 4", "cards_attempted_24h>4"),
        ("cards_attempted_24h at least 4", "cards_attempted_24h>=4"),
        ("cards_attempted_24h at most 4", "cards_attempted_24h<=4"),
        ("cards_attempted_24h below 4", "cards_attempted_24h<4"),
        ("cart_total_usd > $250.50", "cart_total_usd>250.5"),
        ("cards_attempted_24h = 2", "cards_attempted_24h==2"),
    ],
)
def test_comparison_wording(phrase, name):
    context = parsed("fintech_checkout", f"Flag orders when {phrase}.")
    assert [predicate.name for predicate in context.predicates] == [PREFIX + name]


def test_columns_that_are_not_in_the_bundle_are_never_read():
    context = parsed(
        "fintech_checkout", "Flag when secret_generator_flag > 1 or ground_truth_label == fraud."
    )
    assert context.predicates == []
    assert len(context.clauses_not_applied) == 1


def test_predicate_values_follow_the_rows():
    rows = pd.DataFrame({"amount": [10, 400, None, "n/a"], "tier": ["free", "enterprise", None, "free"]})
    over = Predicate("compare", "amount", 350.0, ">").evaluate(rows)
    tier = Predicate("category", "tier", "enterprise").evaluate(rows)
    note = Predicate("mention", "note", "whine").evaluate(rows)
    assert over.tolist() == [False, True, False, False]
    assert tier.tolist() == [False, True, False, False]
    assert note.tolist() == [False, False, False, False]


def test_editing_a_threshold_in_the_policy_changes_the_scores(worker):
    slug = "fintech_checkout"
    template = load_template(slug)
    rows = rows_of(slug, "validation")
    worker.sync(bundle_for(slug))
    before = worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows))

    edited = template["natural_language_policy"].replace(
        "cards_attempted_24h >= 3", "cards_attempted_24h >= 2"
    )
    assert edited != template["natural_language_policy"]
    synced = worker.sync(bundle_for(slug, natural_language_policy=edited, policy_version=2))
    after = worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows))

    assert PREFIX + "cards_attempted_24h>=2" in synced.policy_predicates
    changed = [
        index
        for index, (old, new) in enumerate(zip(before.scores, after.scores, strict=True))
        if abs(old.p_safe - new.p_safe) > 1e-6
    ]
    assert changed, "no score moved after the policy threshold was edited"


@settings(max_examples=200, deadline=None)
@given(text=st.text(max_size=300))
def test_any_policy_text_parses_into_zero_one_columns(text):
    bundle = bundle_for("fintech_checkout")
    anchors = typed([anchor.row_data for anchor in bundle.anchors], bundle.column_kinds)
    predicates, not_applied = parse_policy(text, bundle.column_kinds, anchors)
    columns = predicate_columns(predicates, anchors)
    assert len(columns) == len(anchors)
    assert all(isinstance(clause, str) for clause in not_applied)
    if predicates:
        assert set(columns.stack().unique()) <= {"0", "1"}
