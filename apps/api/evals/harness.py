import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal, Self

import httpx
from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, model_validator

from app.config import Settings
from app.services.nebius_llm import completion_evidence, token_cost

V1 = "/api/v1"
CASES_PATH = Path(__file__).with_name("cases.json")
SAMPLES = Path("templates/generated/connect_samples")
Kind = Literal["forensics", "vision"]
Split = Literal["dev", "heldout"]
KINDS: tuple[Kind, ...] = ("forensics", "vision")
SPLITS: tuple[Split, ...] = ("dev", "heldout")
BURSTS = 6


class Case(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    kind: Kind
    split: Split
    slug: str | None = None
    image: str | None = None
    expected_columns: list[str] = []
    expected_classes: list[str] = []
    target_column: str | None = None
    expects_policy: bool = False

    @model_validator(mode="after")
    def has_its_subject(self) -> Self:
        if self.kind == "forensics" and not self.slug:
            raise ValueError(f"{self.id}: a forensics case names a workspace slug")
        if self.kind == "vision" and not (self.image and (self.expected_columns or self.expected_classes)):
            raise ValueError(f"{self.id}: a vision case names an image and expected columns or classes")
        return self


class CaseResult(BaseModel):
    id: str
    kind: Kind
    split: Split
    passed: bool
    reasons: list[str]
    model: str | None = None
    returned_models: list[str | None] = []
    usage_complete: bool = False
    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0

    def confirms(self, model: str | None) -> bool:
        """The API's selected model and each SDK reply must agree."""
        return (
            bool(model)
            and self.model == model
            and self.calls > 0
            and self.returned_models == [model] * self.calls
        )


def load_cases(datasets_dir: Path, path: Path = CASES_PATH) -> list[Case]:
    cases = [Case.model_validate(item) for item in json.loads(path.read_text(encoding="utf-8"))]
    ids = [case.id for case in cases]
    if len(set(ids)) != len(ids):
        raise ValueError("case ids are not unique")
    for kind in KINDS:
        for split in SPLITS:
            if not any(case.kind == kind and case.split == split for case in cases):
                raise ValueError(f"no {kind} case in the {split} split")
    for case in cases:
        if case.image and not (datasets_dir / SAMPLES / case.image).is_file():
            raise ValueError(f"{case.id}: image {case.image} is not in {datasets_dir / SAMPLES}")
    return cases


def score_forensics(brief: dict[str, Any]) -> tuple[bool, list[str]]:
    reasons = []
    if brief["narrative_withheld"]:
        reasons.append("narrative withheld")
    if brief["ungrounded_numbers"]:
        reasons.append(f"ungrounded numbers: {brief['ungrounded_numbers']}")
    if brief["rejected_metrics"]:
        reasons.append(f"{len(brief['rejected_metrics'])} rejected metric(s)")
    if not brief["verified_metrics"]:
        reasons.append("no verified metric")
    if not brief["ledger"]:
        reasons.append("no ledger query")
    return not reasons, reasons


def normalise(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "_", name.lower())


def score_vision(draft: dict[str, Any], case: Case) -> tuple[bool, list[str]]:
    reasons = []
    drafted = {normalise(name) for name in draft["columns"]}
    missing = [name for name in case.expected_columns if normalise(name) not in drafted]
    if missing:
        reasons.append(f"missing columns: {missing}")
    classes = {normalise(name) for name in draft["class_descriptions"]}
    absent = [name for name in case.expected_classes if normalise(name) not in classes]
    if absent:
        reasons.append(f"missing classes: {absent}")
    if case.target_column is not None and normalise(draft["target_column"] or "") != normalise(
        case.target_column
    ):
        reasons.append(f"target column is {draft['target_column']!r}, expected {case.target_column!r}")
    if case.expects_policy and not draft["natural_language_policy"].strip():
        reasons.append("policy text is empty")
    return not reasons, reasons


async def flagged_decision(client: httpx.AsyncClient, app: FastAPI, slug: str) -> dict[str, Any] | None:
    """The first zero-day decision with a Visual Evidence image that an anomaly burst produces."""
    queue = app.state.streams.subscribe(slug)
    try:
        for _ in range(BURSTS):
            await client.post(
                f"{V1}/workspaces/{slug}/stream/control", json={"action": "inject_anomaly_burst"}
            )
        created = [
            data
            for event, data in (queue.get_nowait() for _ in range(queue.qsize()))
            if event == "decision_created"
        ]
    finally:
        app.state.streams.unsubscribe(slug, queue)
    return next((item for item in created if item["evidence_image"]), None)


async def request_for(
    client: httpx.AsyncClient, app: FastAPI, case: Case, datasets_dir: Path
) -> httpx.Response | str:
    if case.kind == "forensics":
        assert case.slug is not None
        decision = await flagged_decision(client, app, case.slug)
        if decision is None:
            return f"no zero-day decision with an evidence image in {BURSTS} bursts"
        return await client.post(f"{V1}/decisions/{decision['id']}/forensics")
    assert case.image is not None
    image = (datasets_dir / SAMPLES / case.image).read_bytes()
    return await client.post(
        f"{V1}/workspaces/eval_lane/ingest", files={"file": (case.image, image, "image/png")}
    )


async def run_case(client: httpx.AsyncClient, app: FastAPI, case: Case) -> CaseResult:
    with completion_evidence() as replies:
        response = await request_for(client, app, case, app.state.settings.datasets_dir)
    models = [model for model, _ in replies]
    base = {"id": case.id, "kind": case.kind, "split": case.split, "returned_models": models}
    if isinstance(response, str):
        return CaseResult(**base, passed=False, reasons=[response])
    if response.status_code != 200:
        return CaseResult(
            **base, passed=False, reasons=[f"HTTP {response.status_code}: {response.json().get('detail')}"]
        )
    body = response.json()
    output = body if case.kind == "forensics" else body["draft"]
    passed, reasons = score_forensics(output) if case.kind == "forensics" else score_vision(output, case)
    usage = output["usage"]
    model = output.get("model")
    complete = bool(replies) and len(replies) == usage["calls"] and all(counted for _, counted in replies)
    return CaseResult(**base, passed=passed, reasons=reasons, model=model, usage_complete=complete, **usage)


async def run_cases(client: httpx.AsyncClient, app: FastAPI, cases: list[Case]) -> list[CaseResult]:
    return [await run_case(client, app, case) for case in cases]


def accuracy(results: list[CaseResult]) -> dict[str, Any]:
    passed = sum(result.passed for result in results)
    return {"cases": len(results), "passed": passed, "accuracy": passed / len(results) if results else None}


def summarise(results: list[CaseResult], settings: Settings, health: dict[str, Any]) -> dict[str, Any]:
    groups: dict[str, list[CaseResult]] = defaultdict(list)
    for result in results:
        groups[result.kind].append(result)
        groups[f"{result.kind}/{result.split}"].append(result)
    prompt = sum(result.prompt_tokens for result in results)
    completion = sum(result.completion_tokens for result in results)
    # This estimates uncached token cost. An error or missing usage makes the run total unknown.
    prices = (settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok)
    cost = None
    if results and all(r.usage_complete and r.confirms(r.model) for r in results):
        cost = token_cost(prices, prompt, completion)
    return {
        "models": {
            "fast": health["nebius_token_factory"]["fast_model"],
            "reasoning": health["nebius_token_factory"]["reasoning_model"],
        },
        "overall": accuracy(results),
        "by_group": {name: accuracy(items) for name, items in sorted(groups.items())},
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "tokens_per_case": (prompt + completion) / len(results) if results else None,
        "cost_usd": cost,
    }
