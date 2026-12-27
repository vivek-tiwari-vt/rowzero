import json
import re
from functools import partial

import httpx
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
    assert all(
        r.model == run.NVIDIA_MODEL and r.returned_models == [run.NVIDIA_MODEL] * r.calls for r in results
    )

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
    monkeypatch.setattr(run, "EvalSettings", lambda **_: settings)
    monkeypatch.setattr(run, "create_app", partial(run.create_app, llm=token_factory.llm()))
    monkeypatch.setattr(run, "load_cases", lambda _: [case])
    monkeypatch.setattr(run, "REPORTS", tmp_path)

    assert await run.main() == (0 if passed else 1)
    output = capsys.readouterr().out
    assert "overall" in output and "vision/dev" in output
    assert ("FAIL v" in output) is not passed
    [report] = tmp_path.glob("*.json")
    assert json.loads(report.read_text())["results"][0]["passed"] is passed


def test_eval_uses_only_token_factory_settings_from_the_host(monkeypatch, tmp_path) -> None:
    path = tmp_path / "fixture.env"
    path.write_text(
        "NEBIUS_API_KEY=from-file\nNEBIUS_INSTALLATION=real\nNEBIUS_IAM_TOKEN=fake\n"
        "GPU_SPEND_LIMIT_USD=50\nTAVILY_API_KEY=fake\nDATABASE_URL=production\n"
        "DATASETS_DIR=/private-data\nNEBIUS_REASONING_MODEL_ID=from-file\n"
    )
    monkeypatch.delenv("NEBIUS_REASONING_MODEL_ID", raising=False)
    monkeypatch.setenv("NEBIUS_API_KEY", "from-process")
    monkeypatch.setenv("COMPOSIO_API_KEY", "fake")
    monkeypatch.setenv("NEBIUS_TRACING_KEY", "fake")
    monkeypatch.setenv("NEBIUS_PROJECT_ID", "real")
    monkeypatch.setenv("LLM_SPEND_LIMIT_USD_PER_DAY", "0.13")
    config = run.EvalSettings(_env_file=path, database_url="test", heartbeat_s=0)
    assert config.nebius_api_key == "from-process" and config.nebius_reasoning_model_id == "from-file"
    assert config.llm_spend_limit_usd_per_day == 0.13
    assert config.database_url == "test" and config.datasets_dir == REPO_ROOT / "datasets"
    assert not config.nebius_project_id and not config.nebius_installation and not config.nebius_iam_token
    assert not config.is_nebius_connected and config.gpu_spend_limit_usd == 0
    assert not config.tavily_api_key and not config.composio_api_key and not config.nebius_tracing_key


async def test_the_local_worker_still_works_with_a_process_token(monkeypatch) -> None:
    monkeypatch.setenv("WORKER_TOKEN", "test-key")
    gpu = run.in_process_gpu()
    try:
        assert (await gpu.tiers[0].http.get("/context")).status_code == 200
    finally:
        await gpu.aclose()


@pytest.mark.parametrize("limit", [0, -1, float("nan"), float("inf")])
async def test_invalid_limits_stop_before_contacting_token_factory(monkeypatch, settings, limit) -> None:
    settings.llm_spend_limit_usd_per_day = limit
    monkeypatch.setattr(run, "EvalSettings", lambda **_: settings)
    monkeypatch.setattr(run, "create_app", lambda *a, **kw: pytest.fail("unexpected contact"))
    assert await run.main(require_nvidia=True) == 2


async def test_untrusted_token_factory_hosts_and_invalid_prices_stop_before_contact(
    monkeypatch, settings
) -> None:
    monkeypatch.setattr(run, "EvalSettings", lambda **_: settings)
    monkeypatch.setattr(run, "create_app", lambda *a, **kw: pytest.fail("unexpected contact"))
    settings.llm_input_usd_per_mtok = -0.01
    assert await run.main() == 2
    settings.nebius_base_url = "https://unrelated.nebius.cloud/v1"
    assert await run.main(require_nvidia=True) == 2


@pytest.fixture
def eval_app(monkeypatch, tmp_path, settings, token_factory):
    monkeypatch.setattr(run, "EvalSettings", lambda **_: settings)
    monkeypatch.setattr(run, "load_cases", lambda _: [CASE])
    monkeypatch.setattr(run, "REPORTS", tmp_path)
    llm = token_factory.llm()
    monkeypatch.setattr(run, "create_app", partial(run.create_app, llm=llm))
    return llm


@pytest.mark.parametrize("force_override", [True, False])
async def test_nvidia_cannot_be_replaced_or_forced_when_unlisted(
    eval_app, token_factory, force_override, tmp_path
) -> None:
    token_factory.models.remove(run.NVIDIA_MODEL)
    if force_override:
        eval_app.overrides["reasoning"] = run.NVIDIA_MODEL
    assert await run.main(require_nvidia=True) == 2
    assert not token_factory.requests and not list(tmp_path.glob("*.json"))


@pytest.mark.parametrize("limit", [0.1, 100])
async def test_nvidia_report_verifies_replies_and_caps_estimated_spend(
    eval_app, settings, token_factory, tmp_path, limit
) -> None:
    settings.llm_spend_limit_usd_per_day = limit
    settings.llm_input_usd_per_mtok = 999
    token_factory.replies.append({"content": json.dumps(DRAFT)})
    assert await run.main(require_nvidia=True) == 0
    [report] = tmp_path.glob("*.json")
    data = json.loads(report.read_text())
    summary = data["summary"]
    assert summary["required_model"] == run.NVIDIA_MODEL
    assert summary["token_factory_url"] == "https://api.tokenfactory.nebius.com/v1"
    assert summary["estimated_limit_usd"] == eval_app.daily.limit_usd == min(limit, 1.0)
    assert summary["cost_usd"] == pytest.approx((100 * 0.30 + 20 * 0.90) / 1e6)
    assert data["results"][0]["returned_models"] == [run.NVIDIA_MODEL]


async def test_a_low_limit_blocks_generation(eval_app, settings, token_factory) -> None:
    settings.llm_spend_limit_usd_per_day = 0.00001
    assert await run.main(require_nvidia=True) == 1
    assert not token_factory.requests


@pytest.mark.parametrize("changes", [{"model": "fallback"}, {"model": None}, {"choices": []}])
async def test_nvidia_needs_the_right_model_on_the_actual_reply(
    monkeypatch, settings, token_factory, tmp_path, changes
) -> None:
    reply = token_factory.handle

    def alter(request: httpx.Request) -> httpx.Response:
        response = reply(request)
        if request.url.path.endswith("/models"):
            return response
        return httpx.Response(200, json=response.json() | changes)

    monkeypatch.setattr(token_factory, "handle", alter)
    token_factory.replies.append({"content": json.dumps(DRAFT)})
    monkeypatch.setattr(run, "EvalSettings", lambda **_: settings)
    monkeypatch.setattr(run, "create_app", partial(run.create_app, llm=token_factory.llm()))
    monkeypatch.setattr(run, "load_cases", lambda _: [CASE])
    monkeypatch.setattr(run, "REPORTS", tmp_path)
    assert await run.main(require_nvidia=True) == 1
    [report] = tmp_path.glob("*.json")
    data = json.loads(report.read_text())
    assert data["summary"]["cost_usd"] is None
    assert not data["results"][0]["passed"]


async def test_empty_results_are_never_a_pass(monkeypatch, eval_app, tmp_path) -> None:
    async def empty(*_):
        return []

    monkeypatch.setattr(run, "run_cases", empty)
    assert await run.main(require_nvidia=True) == 1
    assert not list(tmp_path.glob("*.json"))
    monkeypatch.setattr(run, "load_cases", lambda _: [])
    assert await run.main(require_nvidia=True) == 2


def test_a_nominal_pass_without_complete_evidence_does_not_confirm_the_model() -> None:
    result = CaseResult(id="v", kind="vision", split="dev", passed=True, reasons=[], model=run.NVIDIA_MODEL)
    assert not result.confirms(run.NVIDIA_MODEL)
    result.calls = 2
    result.returned_models = ["fallback", run.NVIDIA_MODEL]
    assert not result.confirms(run.NVIDIA_MODEL)
