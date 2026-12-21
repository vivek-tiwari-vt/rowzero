import json

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.schemas.seed import SeedTemplate
from app.services.arena_runner import compute_cost, confusion_matrix, expected_calibration_error
from tests.conftest import Api, ScriptedTokenFactory
from tests.test_api_endpoints import sse_events

V1 = "/api/v1"
SLUG = "fintech_checkout"


def test_calibration_error_is_the_weighted_gap_between_confidence_and_accuracy() -> None:
    assert expected_calibration_error([0.9] * 10, [True] * 9 + [False]) == pytest.approx(0.0)
    assert expected_calibration_error([1.0] * 4, [False] * 4) == pytest.approx(1.0)
    assert expected_calibration_error([0.0] * 4, [False] * 4) == pytest.approx(0.0)
    # Two bins: 0.95 said, 0.5 right (gap 0.45, half the rows); 0.55 said, 1.0 right (gap 0.45, half the rows).
    mixed = expected_calibration_error([0.95, 0.95, 0.55, 0.55], [True, False, True, True])
    assert mixed == pytest.approx(0.45)


@given(
    st.lists(
        st.tuples(st.floats(min_value=0, max_value=1, allow_nan=False), st.booleans()),
        min_size=1,
        max_size=60,
    )
)
def test_calibration_error_stays_between_zero_and_one(answers: list[tuple[float, bool]]) -> None:
    error = expected_calibration_error([said for said, _ in answers], [hit for _, hit in answers])
    assert -1e-9 <= error <= 1 + 1e-9


def test_confusion_matrix_counts_true_class_by_predicted_class() -> None:
    classes = ["ok", "review", "fraud"]
    truth = ["ok", "ok", "ok", "review", "fraud", "fraud"]
    predicted = ["ok", "review", "ok", "review", "ok", "fraud"]
    matrix = confusion_matrix(truth, predicted, classes)
    assert matrix.labels == classes
    assert matrix.counts == [[2, 1, 0], [0, 1, 0], [1, 0, 1]]


def test_an_answer_outside_the_classes_is_the_other_column_only_when_it_happens() -> None:
    classes = ["ok", "fraud"]
    matrix = confusion_matrix(["ok", "fraud", "fraud"], ["ok", "", "martian"], classes)
    assert matrix.labels == ["ok", "fraud", "other"]
    assert matrix.counts == [[1, 0, 0], [0, 0, 2]]


@given(
    st.lists(
        st.tuples(st.sampled_from(["a", "b", "c"]), st.sampled_from(["a", "b", "c", "", "zzz"])),
        min_size=1,
        max_size=80,
    )
)
def test_confusion_counts_sum_to_the_rows_and_each_row_to_its_support(answers: list[tuple[str, str]]) -> None:
    truth, predicted = [real for real, _ in answers], [said for _, said in answers]
    matrix = confusion_matrix(truth, predicted, ["a", "b", "c"])
    assert sum(map(sum, matrix.counts)) == len(answers)
    assert [sum(row) for row in matrix.counts] == [truth.count(name) for name in ["a", "b", "c"]]
    assert all(len(row) == len(matrix.labels) for row in matrix.counts)


def test_compute_cost_needs_a_configured_price() -> None:
    assert compute_cost([10.0, 30.0], 0.0) is None
    assert compute_cost([10.0, 30.0], 3.6) == pytest.approx(0.02 / 1000)


async def test_the_llm_lane_is_scored_and_priced_from_its_token_use(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, templates: list[SeedTemplate]
) -> None:
    fintech = templates[0]
    safe = fintech.safe_classes[0]
    answer = {"content": json.dumps({"label": safe, "confidence": 0.9})}
    token_factory.replies += [answer] * 37 + [
        {"content": "no idea"},
        {"content": '{"label": "martian"}'},
        answer,
    ]
    settings = api_with_llm.app.state.settings
    settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok = 0.5, 2.0
    settings.api_hourly_usd, settings.worker_hourly_usd = 3.6, 7.2

    response = await api_with_llm.client.post(
        f"{V1}/workspaces/{SLUG}/arena/run", json={"anchor_count": 8, "test_rows": 40}
    )
    events = sse_events(response.text)
    assert events[-1][0] == "arena_summary", events[-1]
    lanes = {lane["lane"]: lane for lane in events[-1][1]["lanes"]}
    prompted = lanes["csv_prompt_llm"]
    assert (prompted["status"], prompted["rows"]) == ("completed", 40)
    assert "nvidia/Nemotron-3_5-Lightning" in prompted["detail"]
    assert prompted["tokens_per_decision"] == 120
    assert prompted["cost_per_10k_usd"] == pytest.approx((100 * 0.5 + 20 * 2.0) / 1_000_000 * 10_000)
    assert prompted["false_alarms"] <= 2, "only the two unusable answers can be flagged: the rest said safe"
    assert prompted["exposure_missed_usd"] > 0
    assert lanes["cold_start_xgboost"]["cost_per_10k_usd"] > 0
    assert lanes["rowzero_gpu"]["cost_per_10k_usd"] > 0
    assert [data["done"] for event, data in events if data.get("lane") == "csv_prompt_llm"] == [25, 40]

    assert len(token_factory.requests) == 40
    prompt = token_factory.requests[0]["messages"][0]["content"]
    assert fintech.natural_language_policy in prompt and "Labelled examples (CSV)" in prompt
    assert prompt.count("\n") > 8 + 4
    sent = json.dumps(token_factory.requests)
    for row in fintech.holdout[-40:] + fintech.anchors:
        for column in fintech.pii_columns:
            assert str(row[column]) not in sent
    assert token_factory.requests[0]["chat_template_kwargs"] == {"enable_thinking": False}
