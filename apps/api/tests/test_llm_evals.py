import json
import re
from functools import partial

import pytest

from app.config import REPO_ROOT
from evals import run
from evals.harness import (
    CASES_PATH,
    Case,
    CaseResult,
    load_cases,
    run_cases,
    score_forensics,
    score_vision,
    summarise,
)
from evals.run import write_report
from tests.conftest import Api, ScriptedTokenFactory
from tests.test_forensics_agent import SQL, grounded_brief, invented_brief, sql_call
from tests.test_vision_connect import DRAFT

V1 = "/api/v1"
BRIEF = {
    "narrative_withheld": False,
    "ungrounded_numbers": [],
    "rejected_metrics": [],
    "verified_metrics": [{"label": "x"}],
    "ledger": [{"sql": SQL}],
}
CASE = Case(
    id="v",
    kind="vision",
    split="dev",
    image="table_shipments.png",
    expected_columns=["shipment_id", "cargo_value_usd"],
    target_column="status",
    expected_classes=["on_time", "Customs Hold"],
    expects_policy=True,
)


def test_the_shipped_cases_validate_and_cover_both_splits() -> None:
    cases = load_cases(REPO_ROOT / "datasets")
    assert {(case.kind, case.split) for case in cases} == {
        (kind, split) for kind in ("forensics", "vision") for split in ("dev", "heldout")
    }
    assert sum(case.kind == "forensics" for case in cases) == 6


def test_a_case_with_unknown_keys_or_a_missing_image_is_refused(tmp_path) -> None:
    with pytest.raises(ValueError):
        Case.model_validate({"id": "a", "kind": "forensics", "split": "dev", "slug": "x", "extra": 1})
    path = tmp_path / "cases.json"
    path.write_text(CASES_PATH.read_text().replace("memo_policy.png", "nope.png"))
    with pytest.raises(ValueError, match="nope.png"):
        load_cases(REPO_ROOT / "datasets", path)


def test_a_grounded_brief_passes_and_a_withheld_one_says_why() -> None:
    assert score_forensics(BRIEF) == (True, [])
    passed, reasons = score_forensics(
        BRIEF | {"narrative_withheld": True, "ungrounded_numbers": ["87%"], "ledger": []}
    )
    assert not passed and reasons == ["narrative withheld", "ungrounded numbers: ['87%']", "no ledger query"]


def test_a_draft_is_scored_on_columns_target_and_policy() -> None:
    assert score_vision(DRAFT, CASE) == (True, [])
    draft = DRAFT | {
        "columns": {"Shipment ID": "x"},
        "target_column": "outcome",
        "natural_language_policy": " ",
        "class_descriptions": {},
    }
    passed, reasons = score_vision(draft, CASE)
    assert not passed and reasons == [
        "missing columns: ['cargo_value_usd']",
        "missing classes: ['on_time', 'Customs Hold']",
        "target column is 'outcome', expected 'status'",
        "policy text is empty",
    ]


async def test_the_runner_reports_accuracy_per_split_and_token_cost(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    cases = load_cases(REPO_ROOT / "datasets")
    forensic_replies = [[sql_call(), {"content": "done"}, grounded_brief]] * 3 + [
        [sql_call(), {"content": "done"}, invented_brief, invented_brief]
    ] * 3
    for replies in forensic_replies:
        token_factory.replies += replies
    for case in cases:
        if case.kind == "vision":
            token_factory.replies.append({"content": json.dumps(DRAFT)})
    results = await run_cases(api_with_llm.client, api_with_llm.app, cases)
    assert [r.passed for r in results if r.kind == "forensics"] == [True] * 3 + [False] * 3

    health = (await api_with_llm.client.get(f"{V1}/health")).json()
    settings = api_with_llm.app.state.settings
    summary = summarise(results, settings, health)
    assert summary["by_group"]["forensics/dev"]["accuracy"] == 1.0
    assert summary["by_group"]["forensics/heldout"] == {"cases": 3, "passed": 0, "accuracy": 0.0}
    assert summary["by_group"]["vision/dev"]["cases"] == 1
    assert summary["models"]["reasoning"] == "nvidia/Nemotron-3.5-Super-VL"
    assert summary["prompt_tokens"] == 100 * (3 * 3 + 3 * 4 + 3) and summary["cost_usd"] is None

    settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok = 1.0, 2.0
    cost = summarise(results, settings, health)["cost_usd"]
    assert cost == pytest.approx((summary["prompt_tokens"] + 2 * summary["completion_tokens"]) / 1e6)


def test_a_report_is_written_under_a_utc_stamp_with_summary_and_results(tmp_path) -> None:
    result = CaseResult(id="a", kind="vision", split="dev", passed=True, reasons=[])
    report = write_report([result], {"overall": {"cases": 1}}, tmp_path)
    assert re.fullmatch(r"\d{8}T\d{6}Z\.json", report.name) and report.parent == tmp_path
    body = json.loads(report.read_text())
    assert body["summary"] == {"overall": {"cases": 1}} and body["results"][0]["id"] == "a"


@pytest.mark.parametrize("passed", [True, False])
async def test_runner_prints_the_report_and_fails_if_a_case_fails(
    passed: bool, monkeypatch, tmp_path, capsys, settings, token_factory: ScriptedTokenFactory
) -> None:
    case = CASE if passed else CASE.model_copy(update={"target_column": "wrong"})
    token_factory.replies.append({"content": json.dumps(DRAFT)})
    monkeypatch.setattr(run, "Settings", lambda **_: settings)
    monkeypatch.setattr(run, "create_app", partial(run.create_app, llm=token_factory.llm()))
    monkeypatch.setattr(run, "load_cases", lambda _: [case])
    monkeypatch.setattr(run, "REPORTS", tmp_path)

    assert await run.main() == (0 if passed else 1)
    output = capsys.readouterr().out
    assert "overall" in output and "vision/dev" in output
    assert ("FAIL v" in output) is not passed
    [report] = tmp_path.glob("*.json")
    assert json.loads(report.read_text())["results"][0]["passed"] is passed
