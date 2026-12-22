import json
import math
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Policy, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import RescueAction, RowScore, Telemetry
from app.schemas.automations import DecidedBy
from app.schemas.gpu import MAX_ROWS, GPUBatchScoreResponse, GPUContextBundle, GPURowScore
from app.schemas.profile import ControllableLever, SchemaProfile
from app.services.counterfactual import candidates, priced, rank
from app.services.gpu_client import GpuClient
from app.services.profiler import redact_row
from app.services.tracing import recorder
from app.services.workspaces import Rejected

# One order of a business, as it is stored.
MAX_ROW_BYTES = 20_000


@dataclass
class Evaluation:
    row: dict[str, Any]
    score: GPURowScore
    value_at_risk: float
    is_risky: bool
    is_ood: bool
    actions: list[RescueAction] = field(default_factory=list)
    priced_candidates: list[RescueAction] = field(default_factory=list)
    gpu_ms: float = 0.0
    engine_used: str = ""


@dataclass
class Meter:
    """Adds up what the worker reported across the calls of one request."""

    gpu_inference_ms: float = 0.0
    rows_scored: int = 0
    last: GPUBatchScoreResponse | None = None
    tier: str = ""

    def add(self, response: GPUBatchScoreResponse, tier: str) -> None:
        self.gpu_inference_ms += response.gpu_inference_ms
        self.rows_scored += len(response.scores)
        self.last, self.tier = response, tier

    def telemetry(self) -> Telemetry:
        return Telemetry(
            gpu_inference_ms=self.gpu_inference_ms,
            gpu_device_name=self.last.gpu_device_name,
            gpu_vram_allocated_mb=self.last.gpu_vram_allocated_mb,
            engine_used=self.last.engine_used,
            tier=self.tier,
            rows_scored=self.rows_scored,
            unobserved_classes=self.last.unobserved_classes,
        )


def value_at_risk(row: dict[str, Any], workspace: Workspace) -> float:
    value = row.get(workspace.value_at_risk_column)
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        return 0.0
    return max(float(value), 0.0)


def masked(row: dict, workspace: Workspace, policy: Policy, key: bytes) -> dict:
    """The row without its outcome columns and with PII replaced, as it is stored and scored."""
    outcomes = {policy.target_column, policy.regression_column}
    features = {name: value for name, value in row.items() if name not in outcomes}
    return redact_row(features, SchemaProfile.model_validate(workspace.schema_profile), key)


async def demo_rows(session: AsyncSession, workspace: Workspace, sent: list[dict]) -> list[dict]:
    """A demo's own stored rows that `sent` names by id. Everyone sees what is scored in a shared demo, so
    nothing but the id of a sent row is used."""
    profile = SchemaProfile.model_validate(workspace.schema_profile)
    id_column = next((column.name for column in profile.columns if column.kind == "id"), None)
    names = [str(row.get(id_column)) for row in sent]
    found = await session.execute(
        select(WorkspaceRow.external_row_id, WorkspaceRow.masked_payload).where(
            WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.external_row_id.in_(names)
        )
    )
    stored = {name: payload for name, payload in found}
    if any(name not in stored for name in names):
        raise Rejected(
            "A demo that everyone shares only scores its own orders, named by their id. "
            "Add your own business to score your own."
        )
    return [stored[name] for name in names]


def known_values(row: dict, workspace: Workspace) -> dict:
    """The row's values in the business's own columns. Refused when they are more than one order holds."""
    columns = SchemaProfile.model_validate(workspace.schema_profile).columns
    known = {column.name: row[column.name] for column in columns if column.name in row}
    if len(json.dumps(known)) > MAX_ROW_BYTES:
        raise Rejected(f"An order can hold at most {MAX_ROW_BYTES // 1000} KB.")
    return known


def levers_of(workspace: Workspace) -> list[ControllableLever]:
    return [ControllableLever.model_validate(lever) for lever in workspace.controllable_levers]


def row_score(evaluation: Evaluation) -> RowScore:
    return RowScore(
        **evaluation.score.model_dump(),
        is_ood=evaluation.is_ood,
        is_risky=evaluation.is_risky,
        value_at_risk_usd=evaluation.value_at_risk,
    )


async def score_features(
    gpu: GpuClient, bundle: GPUContextBundle, rows: list[dict[str, Any]], meter: Meter, persist: bool = True
) -> list[GPURowScore]:
    """Scores rows on the model's feature columns only, in chunks the worker accepts."""
    scores: list[GPURowScore] = []
    for start in range(0, len(rows), MAX_ROWS):
        features = [
            {name: row.get(name) for name in bundle.column_kinds} for row in rows[start : start + MAX_ROWS]
        ]
        response, tier = await gpu.score(bundle, features, persist=persist)
        meter.add(response, tier)
        scores.extend(response.scores)
    return scores


async def sweep(
    gpu: GpuClient,
    bundle: GPUContextBundle,
    row: dict[str, Any],
    options: list[RescueAction],
    worth: float,
    meter: Meter,
) -> tuple[GPURowScore, list[RescueAction]]:
    """Scores the row and its changed copies in one batch, so every Delta-P is against the same forward pass."""
    scores = await score_features(gpu, bundle, [row] + [row | option.changes for option in options], meter)
    baseline = scores[0]
    return baseline, [
        priced(option, baseline.p_safe, after.p_safe, worth)
        for option, after in zip(options, scores[1:], strict=True)
    ]


def judged(row: dict[str, Any], score: GPURowScore, workspace: Workspace, policy: Policy) -> Evaluation:
    return Evaluation(
        row=row,
        score=score,
        value_at_risk=value_at_risk(row, workspace),
        is_risky=1 - score.p_safe >= policy.risk_threshold,
        is_ood=score.ood_score >= policy.ood_threshold,
    )


async def evaluate(
    gpu: GpuClient,
    workspace: Workspace,
    policy: Policy,
    bundle: GPUContextBundle,
    rows: list[dict[str, Any]],
    meter: Meter,
) -> list[Evaluation]:
    """Scores every row; a risky one also gets its lever changes scored and ranked by Delta-EV (spec 3.1)."""
    levers = levers_of(workspace)
    evaluations = []
    with recorder.step("ask_model", part="model") as step:
        scores = await score_features(gpu, bundle, rows, meter)
        step.set(rows=len(rows))
    shared_ms = meter.gpu_inference_ms / len(rows)
    with recorder.step("price_fixes", part="model"):
        for row, score in zip(rows, scores, strict=True):
            evaluation = judged(row, score, workspace, policy)
            before_sweep = meter.gpu_inference_ms
            options = candidates(row, levers) if evaluation.is_risky and evaluation.value_at_risk > 0 else []
            if options:
                _, evaluation.priced_candidates = await sweep(
                    gpu, bundle, row, options, evaluation.value_at_risk, meter
                )
                evaluation.actions = rank(evaluation.priced_candidates)
            evaluation.gpu_ms = shared_ms + meter.gpu_inference_ms - before_sweep
            evaluation.engine_used = meter.last.engine_used
            evaluations.append(evaluation)
    return evaluations


_last_decided_at = datetime.min.replace(tzinfo=UTC)


def next_decided_at() -> datetime:
    global _last_decided_at
    _last_decided_at = max(datetime.now(UTC), _last_decided_at + timedelta(microseconds=1))
    return _last_decided_at


def to_decision(
    evaluation: Evaluation,
    workspace: Workspace,
    policy: Policy,
    external_row_id: str,
    evidence_image: str | None,
    verdict: tuple[str, DecidedBy | None],
) -> StreamDecision:
    """`verdict` is what `automations.decide` answered for this order."""
    status, decided_by = verdict
    actions = [action.model_dump() for action in evaluation.actions]
    return StreamDecision(
        id=uuid.uuid4(),
        decided_by=decided_by.model_dump(mode="json") if decided_by else None,
        acted_at=datetime.now(UTC) if status == "auto_executed" else None,
        workspace_id=workspace.id,
        policy_id=policy.id,
        created_at=next_decided_at(),
        external_row_id=external_row_id,
        masked_payload=evaluation.row,
        predicted_class=evaluation.score.predicted_class,
        class_probabilities=evaluation.score.class_probabilities,
        p_safe=evaluation.score.p_safe,
        quantile_forecast=evaluation.score.quantiles,
        ood_score=evaluation.score.ood_score,
        is_ood=evaluation.is_ood,
        value_at_risk_usd=evaluation.value_at_risk,
        recommended_action=actions[0] if actions else None,
        alternative_actions=actions[1:],
        execution_status=status,
        executed_action=actions[0] if status == "auto_executed" else None,
        gpu_latency_ms=evaluation.gpu_ms,
        engine_used=evaluation.engine_used,
        evidence_image=evidence_image,
        priced_fixes=[action.model_dump() for action in evaluation.priced_candidates],
    )
