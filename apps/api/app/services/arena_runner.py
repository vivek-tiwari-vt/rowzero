import asyncio
import json
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import f1_score
from sqlalchemy.ext.asyncio import AsyncSession
from xgboost import XGBClassifier

from app.config import Settings
from app.models.entities import AnchorRow, ArenaRun, Policy, Workspace, WorkspaceRow
from app.schemas.api import (
    ArenaLane,
    ArenaProgress,
    ArenaRequest,
    ArenaSummary,
    ConfusionMatrix,
    LaneMetrics,
    LlmUsage,
)
from app.schemas.gpu import GPUContextBundle
from app.schemas.profile import Contract
from app.services.context_bundle import build_bundle, feature_kinds
from app.services.counterfactual import candidates
from app.services.gpu_client import GpuClient
from app.services.nebius_llm import ARENA, LlmReplyInvalid, LlmUnavailable, NebiusLLM, parse_json, token_cost
from app.services.scoring import Meter, levers_of, score_features, value_at_risk
from app.services.workspace_builder import stratified
from app.services.workspaces import Rejected, enabled_anchors, rows_of

BATCH = 25
ECE_BINS = 10
LLM_CONCURRENCY = 8
Event = tuple[str, Contract]


@dataclass
class LaneRun:
    """What one lane answered for each test row, in test-row order."""

    predicted: list[str] = field(default_factory=list)
    confidence: list[float] = field(default_factory=list)
    p_safe: list[float] = field(default_factory=list)
    latency_ms: list[float] = field(default_factory=list)
    ood_score: list[float] = field(default_factory=list)

    def extend(self, other: "LaneRun") -> None:
        for name in ("predicted", "confidence", "p_safe", "latency_ms", "ood_score"):
            getattr(self, name).extend(getattr(other, name))


def expected_calibration_error(confidence: list[float], correct: list[bool]) -> float:
    """Mean gap between stated confidence and accuracy over ten equal-width confidence bins."""
    stated, hits = np.array(confidence), np.array(correct, dtype=float)
    bins = np.minimum((stated * ECE_BINS).astype(int), ECE_BINS - 1)
    return float(
        sum(
            (bins == index).mean() * abs(hits[bins == index].mean() - stated[bins == index].mean())
            for index in np.unique(bins)
        )
    )


def confusion_matrix(truth: list[str], predicted: list[str], classes: list[str]) -> ConfusionMatrix:
    """Counts true class (row) against predicted class (column); an answer outside the classes is the `other` column."""
    other = any(said not in classes for said in predicted)
    labels = classes + ["other"] * other
    counts = [[0] * len(labels) for _ in classes]
    for real, said in zip(truth, predicted, strict=True):
        counts[classes.index(real)][labels.index(said) if said in classes else len(classes)] += 1
    return ConfusionMatrix(labels=labels, counts=counts)


def cheapest_action_cost(row: dict[str, Any], workspace: Workspace) -> float:
    worth = value_at_risk(row, workspace)
    costs = [
        action.direct_cost_usd + action.friction_rate * worth
        for action in candidates(row, levers_of(workspace))
    ]
    return min((cost for cost in costs if cost > 0), default=0.0)


def lane_metrics(
    lane: str,
    detail: str,
    run: LaneRun,
    tests: list[WorkspaceRow],
    workspace: Workspace,
    policy: Policy,
    cost_per_decision_usd: float | None,
    tokens_per_decision: float | None = None,
) -> LaneMetrics:
    """Scores a lane against the held-out labels.

    A row is flagged when 1 - P_safe reaches the policy's risk threshold. Net saved = the value at risk of the
    truly unsafe rows that were flagged, minus the cheapest lever action's cost for every flagged row.
    """
    truth = [row.ground_truth_label for row in tests]
    unsafe = [label not in policy.safe_classes for label in truth]
    flagged = [1 - p_safe >= policy.risk_threshold for p_safe in run.p_safe]
    worth = [value_at_risk(row.masked_payload, workspace) for row in tests]
    caught = sum(value for value, hit, bad in zip(worth, flagged, unsafe, strict=True) if hit and bad)
    missed = sum(value for value, hit, bad in zip(worth, flagged, unsafe, strict=True) if bad and not hit)
    spent = sum(
        cheapest_action_cost(row.masked_payload, workspace)
        for row, hit in zip(tests, flagged, strict=True)
        if hit
    )
    return LaneMetrics(
        lane=lane,
        status="completed",
        detail=detail,
        rows=len(tests),
        macro_f1=float(
            f1_score(truth, run.predicted, labels=sorted(set(truth)), average="macro", zero_division=0)
        ),
        ece=expected_calibration_error(
            run.confidence, [said == real for said, real in zip(run.predicted, truth, strict=True)]
        ),
        p95_latency_ms=float(np.percentile(run.latency_ms, 95)),
        cost_per_10k_usd=None if cost_per_decision_usd is None else cost_per_decision_usd * 10_000,
        exposure_caught_usd=caught,
        exposure_missed_usd=missed,
        false_alarms=sum(hit and not bad for hit, bad in zip(flagged, unsafe, strict=True)),
        net_saved_usd=caught - spent,
        tokens_per_decision=tokens_per_decision,
        confusion=confusion_matrix(truth, run.predicted, list(policy.class_definitions)),
    )


def progress(
    lane: ArenaLane, run: LaneRun, tests: list[WorkspaceRow], workspace: Workspace, policy: Policy
) -> Event:
    """The lane's metrics over the rows it has answered so far, by the same code as its final metrics."""
    done = len(run.predicted)
    partial = lane_metrics(lane, "", run, tests[:done], workspace, policy, None)
    return "arena_progress", ArenaProgress(
        lane=lane, done=done, total=len(tests), macro_f1=partial.macro_f1, net_saved_usd=partial.net_saved_usd
    )


def compute_cost(latency_ms: list[float], hourly_usd: float) -> float | None:
    """Dollars per decision at the configured machine price, or None when no price is configured."""
    return float(np.mean(latency_ms)) / 1000 / 3600 * hourly_usd if hourly_usd > 0 else None


def xgboost_batch(model: XGBClassifier, classes: list[str], safe: list[str], frame: pd.DataFrame) -> LaneRun:
    started = time.perf_counter()
    probabilities = model.predict_proba(frame)
    per_row_ms = (time.perf_counter() - started) * 1000 / len(frame)
    best = probabilities.argmax(axis=1)
    safe_columns = [index for index, name in enumerate(classes) if name in safe]
    return LaneRun(
        predicted=[classes[index] for index in best],
        confidence=probabilities.max(axis=1).tolist(),
        p_safe=probabilities[:, safe_columns].sum(axis=1).tolist(),
        latency_ms=[per_row_ms] * len(frame),
    )


def fit_xgboost(anchors: list[AnchorRow], tests: list[WorkspaceRow], kinds: dict[str, str]):
    """A classifier trained on the anchors' numeric and categorical columns only: it cannot read the policy or notes."""
    usable = [name for name, kind in kinds.items() if kind != "free_text"]
    rows = [anchor.row_payload for anchor in anchors] + [row.masked_payload for row in tests]
    frame = pd.DataFrame([{name: row.get(name) for name in usable} for row in rows])
    numeric = [name for name in usable if kinds[name] == "numeric"]
    frame[numeric] = frame[numeric].apply(pd.to_numeric, errors="coerce")
    encoded = pd.get_dummies(frame, columns=[name for name in usable if name not in numeric], dtype=float)
    classes = sorted({anchor.assigned_label for anchor in anchors})
    model = XGBClassifier(n_estimators=60, max_depth=3, learning_rate=0.3, n_jobs=1, random_state=0)
    model.fit(encoded.iloc[: len(anchors)], [classes.index(anchor.assigned_label) for anchor in anchors])
    return model, classes, encoded.iloc[len(anchors) :]


def csv_prompt(anchors: list[AnchorRow], policy: Policy, kinds: dict[str, str], row: dict[str, Any]) -> str:
    columns = list(kinds)
    table = pd.DataFrame(
        [
            {name: anchor.row_payload.get(name) for name in columns} | {"label": anchor.assigned_label}
            for anchor in anchors
        ]
    )
    return (
        f"Policy:\n{policy.natural_language_rules}\n\nClasses: {json.dumps(policy.class_definitions)}\n\n"
        f"Labelled examples (CSV):\n{table.to_csv(index=False)}\n"
        f"Row to classify (CSV):\n{pd.DataFrame([{name: row.get(name) for name in columns}]).to_csv(index=False)}\n"
        'Answer with one JSON object: {"label": one of the classes, "confidence": a number from 0 to 1}.'
    )


async def csv_batch(
    llm: NebiusLLM,
    usage: LlmUsage,
    gate: asyncio.Semaphore,
    anchors: list[AnchorRow],
    policy: Policy,
    kinds: dict[str, str],
    rows: list[WorkspaceRow],
) -> LaneRun:
    answers = await asyncio.gather(
        *(
            llm_row(llm, csv_prompt(anchors, policy, kinds, row.masked_payload), policy, usage, gate)
            for row in rows
        )
    )
    return LaneRun(
        predicted=[label for label, _, _ in answers],
        confidence=[confidence for _, confidence, _ in answers],
        p_safe=[
            confidence if label in policy.safe_classes else 1 - confidence for label, confidence, _ in answers
        ],
        latency_ms=[elapsed for _, _, elapsed in answers],
    )


async def rowzero_batch(
    gpu: GpuClient, bundle: GPUContextBundle, rows: list[WorkspaceRow], meter: Meter
) -> LaneRun:
    before = meter.gpu_inference_ms
    scores = await score_features(gpu, bundle, [row.masked_payload for row in rows], meter, persist=False)
    per_row_ms = (meter.gpu_inference_ms - before) / len(rows)
    return LaneRun(
        predicted=[score.predicted_class for score in scores],
        confidence=[max(score.class_probabilities.values()) for score in scores],
        p_safe=[score.p_safe for score in scores],
        latency_ms=[per_row_ms] * len(scores),
        ood_score=[score.ood_score for score in scores],
    )


async def llm_row(
    llm: NebiusLLM, prompt: str, policy: Policy, usage: LlmUsage, gate: asyncio.Semaphore
) -> tuple[str, float, float]:
    """One row through the fast model. An unusable answer counts as a wrong one with no confidence."""
    async with gate:
        started = time.perf_counter()
        try:
            reply = await llm.chat(
                "fast", [{"role": "user", "content": prompt}], usage, max_tokens=200, feature=ARENA
            )
            answer = parse_json(reply.text)
            label = str(answer.get("label"))
            confidence = min(max(float(answer.get("confidence", 0.0)), 0.0), 1.0)
        except (LlmReplyInvalid, TypeError, ValueError):
            label, confidence = "", 0.0
        if label not in policy.class_definitions:
            label, confidence = "", 0.0
        return label, confidence, (time.perf_counter() - started) * 1000


async def run_arena(
    session: AsyncSession,
    gpu: GpuClient,
    llm: NebiusLLM,
    settings: Settings,
    workspace: Workspace,
    policy: Policy,
    request: ArenaRequest,
) -> AsyncIterator[Event]:
    """Runs the three lanes on the same anchors and held-out rows, yielding progress and then the summary.

    The arena uses its own worker context, which is never checkpointed, so the live workspace is untouched.
    """
    pool = await enabled_anchors(session, workspace)
    anchors = [
        pool[index] for index in stratified([anchor.assigned_label for anchor in pool], request.anchor_count)
    ]
    tests = [
        row
        for row in await rows_of(session, workspace, "holdout")
        if row.ground_truth_label and (request.include_zero_day or not row.is_zero_day)
    ]
    tests = tests[-request.test_rows :]
    if not tests:
        raise Rejected(
            "This workspace has no held-out labelled rows, so there is nothing to benchmark against."
        )
    kinds = feature_kinds(workspace, policy)
    lanes: list[LaneMetrics] = []
    # Everything is read: no connection waits for the models that follow.
    await session.commit()

    model, classes, encoded = await asyncio.to_thread(fit_xgboost, anchors, tests, kinds)
    trees = LaneRun()
    for start in range(0, len(tests), BATCH):
        batch = await asyncio.to_thread(
            xgboost_batch, model, classes, policy.safe_classes, encoded.iloc[start : start + BATCH]
        )
        trees.extend(batch)
        yield progress("cold_start_xgboost", trees, tests, workspace, policy)
    lanes.append(
        lane_metrics(
            "cold_start_xgboost",
            f"XGBoost trained on {len(anchors)} anchors; numeric and categorical columns only.",
            trees,
            tests,
            workspace,
            policy,
            compute_cost(trees.latency_ms, settings.api_hourly_usd),
        )
    )

    if llm.connected and llm.models["fast"]:
        usage, gate, prompted = LlmUsage(), asyncio.Semaphore(LLM_CONCURRENCY), LaneRun()
        try:
            for start in range(0, len(tests), BATCH):
                prompted.extend(
                    await csv_batch(llm, usage, gate, anchors, policy, kinds, tests[start : start + BATCH])
                )
                yield progress("csv_prompt_llm", prompted, tests, workspace, policy)
            spent = token_cost(
                (settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok),
                usage.prompt_tokens,
                usage.completion_tokens,
            )
            lanes.append(
                lane_metrics(
                    "csv_prompt_llm",
                    f"{llm.models['fast']} given the policy, {len(anchors)} anchors as CSV and the row.",
                    prompted,
                    tests,
                    workspace,
                    policy,
                    None if spent is None else spent / len(tests),
                    (usage.prompt_tokens + usage.completion_tokens) / len(tests),
                )
            )
        except LlmUnavailable as error:
            lanes.append(LaneMetrics(lane="csv_prompt_llm", status="skipped", detail=str(error)))
    else:
        lanes.append(
            LaneMetrics(
                lane="csv_prompt_llm",
                status="skipped",
                detail="Nebius Token Factory is not connected, so this lane did not run.",
            )
        )

    bundle = build_bundle(workspace, policy, anchors, workspace_id=f"arena:{workspace.slug}:{len(anchors)}")
    meter, ours = Meter(), LaneRun()
    for start in range(0, len(tests), BATCH):
        ours.extend(await rowzero_batch(gpu, bundle, tests[start : start + BATCH], meter))
        yield progress("rowzero_gpu", ours, tests, workspace, policy)
    lanes.append(
        lane_metrics(
            "rowzero_gpu",
            f"{meter.last.engine_used} on {meter.last.gpu_device_name} ({meter.tier} tier) with the policy "
            f"and {len(anchors)} anchors.",
            ours,
            tests,
            workspace,
            policy,
            compute_cost(ours.latency_ms, settings.worker_hourly_usd),
        )
    )

    by_lane = {lane.lane: lane.model_dump() for lane in lanes}
    run = ArenaRun(
        workspace_id=workspace.id,
        anchor_count=len(anchors),
        test_row_count=len(tests),
        xgboost_metrics=by_lane["cold_start_xgboost"],
        csv_llm_metrics=by_lane["csv_prompt_llm"],
        rowzero_metrics=by_lane["rowzero_gpu"],
    )
    session.add(run)
    await session.flush()  # the caller commits it with its record line
    summary = ArenaSummary(
        run_id=run.id,
        anchor_count=len(anchors),
        test_row_count=len(tests),
        zero_day_rows=sum(row.is_zero_day for row in tests),
        zero_day_start=next((index for index, row in enumerate(tests) if row.is_zero_day), None),
        lanes=lanes,
    )
    yield "arena_summary", summary
