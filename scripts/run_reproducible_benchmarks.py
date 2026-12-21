#!/usr/bin/env python3
"""Reproducible benchmark of the Arena's lanes across the six seeded templates and four anchor budgets.

It calls the Arena's own functions in process (fit_xgboost, xgboost_batch, csv_batch, rowzero_batch, lane_metrics,
record_feedback, sweep): no HTTP, no re-implemented metric. The GPU worker runs in process on an in-memory object
store and the API's database is a throwaway SQLite file, so Postgres, Redis and S3 are never touched.

One JSON file per engine tier goes to docs/measurements/benchmarks/; docs/BENCHMARK_RESULTS.md is rendered from
every file there. Run it through `make bench` (cpu-dev-fallback) or `make bench-kumo` (kumo-tabular-small-cpu).
"""

import argparse
import asyncio
import importlib.metadata
import json
import platform
import re
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from benchmark_render import ENGINE_CPU, ENGINE_CUDA, ENGINE_FALLBACK, NO_KEY, load_results, render

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from adapters.tabular_foundation import SEED, Engine, KumoEngine, sdm_available, select_engine
from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.models.entities import StreamDecision, WorkspaceRow
from app.schemas.api import LlmUsage
from app.schemas.profile import SchemaProfile
from app.services.active_learning import record_feedback
from app.services.arena_runner import (
    BATCH,
    LLM_CONCURRENCY,
    LaneRun,
    csv_batch,
    fit_xgboost,
    lane_metrics,
    rowzero_batch,
    xgboost_batch,
)
from app.services.context_bundle import build_bundle, feature_kinds
from app.services.counterfactual import candidates
from app.services.forensics_agent import decision_facts, investigate, sandbox_tables
from app.services.forensics_sandbox import ForensicsSandbox
from app.services.gpu_client import GpuClient, Tier
from app.services.nebius_llm import LlmReplyInvalid, LlmUnavailable
from app.services.profiler import redact_row
from app.services.scoring import (
    Meter,
    judged,
    levers_of,
    score_features,
    sweep,
    to_decision,
    value_at_risk,
)
from app.services.seeder import load_templates
from app.services.workspaces import (
    active_policy,
    all_anchors,
    get_workspace,
    live_bundle,
    recent_decisions,
    rows_of,
)
from checkpoint_store import CheckpointStore, MemoryObjects
from server import create_app as create_worker_app
from worker import Worker

BUDGETS = (4, 8, 16, 32)
OVERRIDES = 4
SINGLE_CALLS = 30
SWEEP_ROWS = 15
FORENSIC_BRIEFS = 3
ANCHOR_EPOCH = datetime(2000, 1, 1)
OUT_DIR = REPO_ROOT / "docs" / "measurements" / "benchmarks"
RESULTS_MD = REPO_ROOT / "docs" / "BENCHMARK_RESULTS.md"
PACKAGES = ("numpy", "pandas", "scikit-learn", "xgboost", "structured-data-models", "torch")
AFTER_LAST = "after the last phase commit"
PHASE = re.compile(r"^Phase (\d+)")
REVERT_METHOD = (
    "`git log --reverse` over every commit reachable from HEAD. A commit is a revert when its subject starts with "
    "'Revert' or its message contains 'This reverts commit'. A commit belongs to the phase named by the first commit at "
    "or after it whose subject starts 'Phase N' (the work leading up to that phase); commits after the last such "
    f"commit are '{AFTER_LAST}'."
)


def build_engine(label: str) -> Engine:
    if label == ENGINE_FALLBACK:
        return CalibratedHybridFallbackEngine()
    if label == ENGINE_CPU:
        if not sdm_available():
            raise SystemExit("kumo-tabular-small-cpu needs structured-data-models; run `make bench-kumo`.")
        return KumoEngine(cuda=False)
    return select_engine("cuda")


def spread(values: list[float]) -> dict[str, float] | None:
    if not values:
        return None
    return {
        "p50": float(np.percentile(values, 50)),
        "p95": float(np.percentile(values, 95)),
        "mean": float(np.mean(values)),
        "n": len(values),
    }


def pick_overrides(validation: list[WorkspaceRow], predicted: list[str], count: int) -> list[WorkspaceRow]:
    """Validation rows the model got wrong first (corrections), then the earliest others (confirmations)."""
    wrong = [row for row, said in zip(validation, predicted, strict=True) if said != row.ground_truth_label]
    right = [row for row, said in zip(validation, predicted, strict=True) if said == row.ground_truth_label]
    return (wrong + right)[:count]


def count_reverts(log: str) -> dict[str, Any]:
    """`log` is `git log --reverse --format=%s%x1f%b%x1e`."""
    commits = [
        (item.split("\x1f")[0].strip(), item.split("\x1f")[1]) for item in log.split("\x1e") if item.strip()
    ]
    labels: list[str] = []
    for subject, _ in reversed(commits):
        match = PHASE.match(subject)
        labels.append(f"Phase {match.group(1)}" if match else (labels[-1] if labels else AFTER_LAST))
    labels.reverse()
    per_phase: dict[str, dict[str, int]] = {}
    for (subject, body), label in zip(commits, labels, strict=True):
        entry = per_phase.setdefault(label, {"commits": 0, "reverts": 0})
        entry["commits"] += 1
        entry["reverts"] += subject.startswith("Revert") or "This reverts commit" in body
    return {
        "per_phase": per_phase,
        "total": sum(item["reverts"] for item in per_phase.values()),
        "method": REVERT_METHOD,
    }


def git_facts() -> dict[str, Any]:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=REPO_ROOT, capture_output=True, text=True, check=True
        ).stdout

    return {
        "commit": git("rev-parse", "HEAD").strip(),
        "dirty": bool(git("status", "--porcelain").strip()),
        "reverts": count_reverts(git("log", "--reverse", "--format=%s%x1f%b%x1e")),
    }


def package_versions() -> dict[str, str]:
    found = {"python": platform.python_version()}
    for name in PACKAGES:
        try:
            found[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            continue
    return found


def pick_rows(run: LaneRun, keep: list[int]) -> LaneRun:
    return LaneRun(
        **{
            name: [getattr(run, name)[i] for i in keep]
            for name in ("predicted", "confidence", "p_safe", "latency_ms")
        }
    )


def measured(run: LaneRun, tests: list[WorkspaceRow], workspace, policy, **extra: Any) -> dict[str, Any]:
    whole = lane_metrics("rowzero_gpu", "", run, tests, workspace, policy, None)
    regimes = {}
    for name, zero_day in (("stationary", False), ("zero_day", True)):
        keep = [index for index, row in enumerate(tests) if row.is_zero_day == zero_day]
        part = lane_metrics(
            "rowzero_gpu", "", pick_rows(run, keep), [tests[i] for i in keep], workspace, policy, None
        )
        regimes[name] = {"rows": len(keep), "macro_f1": part.macro_f1, "ece": part.ece}
    return {
        "status": "completed",
        "rows": len(tests),
        "macro_f1": whole.macro_f1,
        "ece": whole.ece,
        "net_saved_usd": whole.net_saved_usd,
        "false_alarms": whole.false_alarms,
        "regimes": regimes,
        "ms_per_row": float(np.mean(run.latency_ms)),
        **extra,
    }


def ood_facts(run: LaneRun, tests: list[WorkspaceRow], policy) -> dict[str, Any]:
    flagged = [score >= policy.ood_threshold for score in run.ood_score]
    return {
        "ood_flagged": {
            "zero_day": sum(hit and row.is_zero_day for hit, row in zip(flagged, tests, strict=True)),
            "stationary": sum(hit and not row.is_zero_day for hit, row in zip(flagged, tests, strict=True)),
        }
    }


def policy_facts(synced) -> dict[str, Any]:
    return {
        "predicates": synced.policy_predicates,
        "clauses_not_applied": synced.policy_clauses_not_applied,
        "fit_ms": synced.fit_ms,
    }


async def stamp_seed_order(session, workspace, template, pii_key: bytes) -> None:
    """The seeder stores the anchors in one transaction, so their database order is arbitrary. Give each the
    position it has in the template's `anchors` split, which is what 'the first N rows' means."""
    profile = SchemaProfile.model_validate(workspace.schema_profile)
    stored = await all_anchors(session, workspace)
    for position, anchor in enumerate(template.anchors):
        features = {name: value for name, value in anchor.items() if name != template.target_column}
        payload = json.loads(json.dumps(redact_row(features, profile, pii_key)))
        match = next(
            row
            for row in stored
            if row.assigned_label == anchor[template.target_column] and row.row_payload == payload
        )
        stored.remove(match)
        match.created_at = ANCHOR_EPOCH + timedelta(seconds=position)
    await session.commit()


async def csv_lane(llm, anchors, policy, kinds, tests) -> dict[str, Any]:
    usage, gate, run = LlmUsage(), asyncio.Semaphore(LLM_CONCURRENCY), LaneRun()
    try:
        for start in range(0, len(tests), BATCH):
            run.extend(
                await csv_batch(llm, usage, gate, anchors, policy, kinds, tests[start : start + BATCH])
            )
    except LlmUnavailable as error:
        return {"status": "not_run", "reason": f"not run: {error}"}
    return {"usage": usage, "run": run}


async def run_cell(session, gpu, llm, settings, slug: str, budget: int) -> dict[str, Any]:
    workspace = await get_workspace(session, slug)
    policy = await active_policy(session, workspace)
    pool = await all_anchors(session, workspace)
    for position, anchor in enumerate(pool):
        anchor.is_enabled = position < budget
    await session.flush()
    anchors = pool[:budget]
    tests = [row for row in await rows_of(session, workspace, "holdout") if row.ground_truth_label]
    kinds = feature_kinds(workspace, policy)
    systems: dict[str, Any] = {}

    started = time.perf_counter()
    model, classes, encoded = fit_xgboost(anchors, tests, kinds)
    fit_ms = (time.perf_counter() - started) * 1000
    systems["xgboost"] = measured(
        xgboost_batch(model, classes, policy.safe_classes, encoded),
        tests,
        workspace,
        policy,
        fit_ms=fit_ms,
        random_state=model.get_params()["random_state"],
    )

    if llm is not None:
        lane = await csv_lane(llm, anchors, policy, kinds, tests)
        if "run" in lane:
            tokens = lane["usage"].prompt_tokens + lane["usage"].completion_tokens
            priced = settings.llm_input_usd_per_mtok > 0 or settings.llm_output_usd_per_mtok > 0
            spent = (
                lane["usage"].prompt_tokens * settings.llm_input_usd_per_mtok
                + lane["usage"].completion_tokens * settings.llm_output_usd_per_mtok
            ) / 1_000_000
            systems["csv_llm"] = measured(
                lane["run"],
                tests,
                workspace,
                policy,
                model=llm.models["fast"],
                tokens_per_decision=tokens / len(tests),
                cost_per_10k_usd=spent / len(tests) * 10_000 if priced else None,
            )
        else:
            systems["csv_llm"] = lane
    else:
        systems["csv_llm"] = {"status": "not_run", "reason": NO_KEY}

    plain = build_bundle(
        workspace, policy, anchors, workspace_id=f"bench:{slug}:{budget}:anchors"
    ).model_copy(update={"natural_language_policy": ""})
    synced, _ = await gpu.sync(plain, persist=False)
    run = await rowzero_batch(gpu, plain, tests, Meter())
    systems["rowzero_anchors"] = measured(
        run, tests, workspace, policy, **ood_facts(run, tests, policy), **policy_facts(synced)
    )

    bundle = build_bundle(workspace, policy, anchors)
    synced, _ = await gpu.sync(bundle, persist=False)
    run = await rowzero_batch(gpu, bundle, tests, Meter())
    systems["rowzero_policy"] = measured(
        run, tests, workspace, policy, **ood_facts(run, tests, policy), **policy_facts(synced)
    )

    validation = [row for row in await rows_of(session, workspace, "validation") if row.ground_truth_label]
    scores = await score_features(
        gpu, bundle, [row.masked_payload for row in validation], Meter(), persist=False
    )
    chosen = pick_overrides(validation, [score.predicted_class for score in scores], OVERRIDES)
    scored_ids = {row.external_row_id for row in tests}
    if scored_ids & {row.external_row_id for row in chosen}:
        raise RuntimeError(f"{slug}: an override row is also a scored holdout row")
    by_row = {row.external_row_id: score for row, score in zip(validation, scores, strict=True)}
    taught = []
    for position, row in enumerate(chosen):
        evaluation = judged(row.masked_payload, by_row[row.external_row_id], workspace, policy)
        decision: StreamDecision = to_decision(evaluation, workspace, policy, row.external_row_id)
        session.add(decision)
        await session.flush()
        known = {anchor.id for anchor in await all_anchors(session, workspace)}
        lift = await record_feedback(session, gpu, decision, workspace, row.ground_truth_label, None)
        added = next(anchor for anchor in await all_anchors(session, workspace) if anchor.id not in known)
        added.created_at = ANCHOR_EPOCH + timedelta(seconds=len(pool) + position)
        await session.flush()
        taught.append({"id": row.external_row_id, "split": "validation", "source": lift.anchor_source})
    run = await rowzero_batch(gpu, await live_bundle(session, workspace, policy), tests, Meter())
    systems["rowzero_policy_overrides"] = measured(
        run, tests, workspace, policy, override_rows=taught, **ood_facts(run, tests, policy)
    )
    return systems


async def forensic_latency(session, llm, workspace, policy, bundle, tests, scores) -> dict[str, Any]:
    if llm is None:
        return {"status": "not_run", "reason": NO_KEY}
    risky = [
        (row, score)
        for row, score in zip(tests, scores, strict=True)
        if 1 - score.p_safe >= policy.risk_threshold
    ][:FORENSIC_BRIEFS]
    decisions = [
        to_decision(
            judged(row.masked_payload, score, workspace, policy), workspace, policy, row.external_row_id
        )
        for row, score in risky
    ]
    session.add_all(decisions)
    await session.flush()
    sandbox = ForensicsSandbox(
        sandbox_tables(await recent_decisions(session, workspace), await all_anchors(session, workspace))
    )
    wall, tokens = [], []
    try:
        for decision in decisions:
            started = time.perf_counter()
            try:
                brief = await investigate(llm, sandbox, decision_facts(decision, workspace, policy))
            except (LlmUnavailable, LlmReplyInvalid) as error:
                return {"status": "not_run", "reason": f"not run: {error}"}
            wall.append((time.perf_counter() - started) * 1000)
            tokens.append(brief.usage.prompt_tokens + brief.usage.completion_tokens)
    finally:
        sandbox.close()
    return {
        "status": "completed",
        "wall_ms": spread(wall),
        "tokens_per_brief": float(np.mean(tokens)),
        "briefs": len(wall),
    }


async def measure_latency(session, gpu, llm, slug: str) -> dict[str, Any]:
    workspace = await get_workspace(session, slug)
    policy = await active_policy(session, workspace)
    pool = await all_anchors(session, workspace)
    for anchor in pool:
        anchor.is_enabled = True
    await session.flush()
    tests = [row for row in await rows_of(session, workspace, "holdout") if row.ground_truth_label]
    bundle = build_bundle(workspace, policy, pool)

    cold = bundle.model_copy(update={"workspace_id": f"bench-cold:{slug}"})
    started = time.perf_counter()
    synced, _ = await gpu.sync(cold, persist=False)
    cold_wall = (time.perf_counter() - started) * 1000

    await gpu.sync(bundle, persist=False)
    rows = [row.masked_payload for row in tests]
    meter = Meter()
    scores = await score_features(gpu, bundle, rows, meter, persist=False)
    per_row = meter.gpu_inference_ms / len(rows)

    wall, worker = [], []
    for row in rows[:SINGLE_CALLS]:
        one = Meter()
        started = time.perf_counter()
        await score_features(gpu, bundle, [row], one, persist=False)
        wall.append((time.perf_counter() - started) * 1000)
        worker.append(one.gpu_inference_ms)

    levers = levers_of(workspace)
    sweepable = [
        (row, found)
        for row, score in zip(rows, scores, strict=True)
        if 1 - score.p_safe >= policy.risk_threshold
        and value_at_risk(row, workspace) > 0
        and (found := candidates(row, levers))
    ]
    sweep_wall, sweep_worker = [], []
    for row, found in sweepable[:SWEEP_ROWS]:
        one = Meter()
        started = time.perf_counter()
        await sweep(gpu, bundle, row, found, value_at_risk(row, workspace), one)
        sweep_wall.append((time.perf_counter() - started) * 1000)
        sweep_worker.append(one.gpu_inference_ms)
    sizes = [len(found) for _, found in sweepable]
    return {
        "single_row": {"calls": len(wall), "wall_ms": spread(wall), "worker_ms": spread(worker)},
        "sweep": {
            "rows_measured": len(sweep_wall),
            "candidates": {"min": min(sizes), "median": float(np.median(sizes)), "max": max(sizes)}
            if sizes
            else None,
            "wall_ms": spread(sweep_wall),
            "worker_ms": spread(sweep_worker),
        },
        "cold_start": {"fit_ms": synced.fit_ms, "sync_wall_ms": cold_wall},
        "score_ms_per_row_batched": per_row,
        "risky_with_candidates_share": len(sweepable) / len(rows),
        "forensic": await forensic_latency(session, llm, workspace, policy, bundle, tests, scores),
    }


async def run_benchmark(
    engine: Engine, settings: Settings, slugs: list[str] | None, budgets: tuple[int, ...], use_llm: bool
) -> dict[str, Any]:
    worker = Worker(engine, CheckpointStore(MemoryObjects()))
    transport = httpx.ASGITransport(app=create_worker_app(worker))
    gpu = GpuClient(
        [Tier("primary", httpx.AsyncClient(transport=transport, base_url="http://primary"))],
        score_timeout_s=600.0,
    )
    templates = {t.slug: t for t in load_templates(settings.datasets_dir) if slugs is None or t.slug in slugs}
    app = create_app(settings if use_llm else settings.model_copy(update={"nebius_api_key": ""}), gpu=gpu)
    results: dict[str, Any] = {}
    async with app.router.lifespan_context(app):
        sessions, llm = app.state.sessions, app.state.llm
        usable = llm if llm.connected and llm.models["fast"] and llm.models["reasoning"] else None
        for slug, template in templates.items():
            async with sessions() as session:
                await stamp_seed_order(
                    session, await get_workspace(session, slug), template, settings.pii_hash_secret.encode()
                )
            cells = {}
            for budget in budgets:
                async with sessions() as session:
                    cells[str(budget)] = await run_cell(session, gpu, usable, settings, slug, budget)
                print(f"  {slug} N={budget} done", flush=True)
            async with sessions() as session:
                latency = await measure_latency(session, gpu, usable, slug)
            results[slug] = {
                "classes": len(template.classes),
                "safe_classes": len(template.safe_classes),
                "cells": cells,
                "latency": latency,
            }
    any_template = next(iter(templates.values()))
    first_cell = next(iter(next(iter(results.values()))["cells"].values()))
    return {
        "schema": 1,
        "engine_used": engine.label,
        "engine": {
            "device_name": engine.device_name,
            "device": "cuda" if engine.label == ENGINE_CUDA else "cpu",
            "reads_policy_text": engine.reads_policy_text,
        },
        "created_utc": datetime.now(UTC).isoformat(timespec="seconds"),
        "git": git_facts(),
        "versions": package_versions(),
        "seeds": {
            "dataset": json.loads((settings.datasets_dir / "templates/generated/manifest.json").read_text())[
                "seed"
            ],
            "xgboost": first_cell["xgboost"]["random_state"],
            "engine": SEED,
        },
        "rows": {
            "anchors": len(any_template.anchors),
            "validation": len(any_template.validation),
            "holdout": len(any_template.holdout),
        },
        "budgets": list(budgets),
        "prices": {
            "worker_hourly_usd": settings.worker_hourly_usd,
            "api_hourly_usd": settings.api_hourly_usd,
            "llm_input_usd_per_mtok": settings.llm_input_usd_per_mtok,
            "llm_output_usd_per_mtok": settings.llm_output_usd_per_mtok,
        },
        "token_factory": {
            "status": (
                f"connected (fast model {llm.models['fast']}, reasoning model {llm.models['reasoning']})"
                if usable is not None
                else NO_KEY.replace("not run", "LLM lane and forensic brief not run")
            )
        },
        "templates": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--engine", choices=(ENGINE_FALLBACK, ENGINE_CPU, ENGINE_CUDA), default=ENGINE_FALLBACK
    )
    parser.add_argument("--templates", help="comma list of template slugs; default all six")
    parser.add_argument("--budgets", default=",".join(map(str, BUDGETS)), help="comma list of anchor budgets")
    parser.add_argument(
        "--no-llm", action="store_true", help="skip the Token Factory lanes even if a key is set"
    )
    parser.add_argument(
        "--render-only", action="store_true", help="only re-render the markdown from the JSON files"
    )
    parser.add_argument("--out-dir", type=Path, default=OUT_DIR)
    parser.add_argument("--results-md", type=Path, default=RESULTS_MD)
    args = parser.parse_args()

    if not args.render_only:
        engine = build_engine(args.engine)
        with tempfile.TemporaryDirectory() as scratch:
            settings = Settings(database_url=f"sqlite+aiosqlite:///{scratch}/bench.db")
            result = asyncio.run(
                run_benchmark(
                    engine,
                    settings,
                    args.templates.split(",") if args.templates else None,
                    tuple(int(item) for item in args.budgets.split(",")),
                    not args.no_llm,
                )
            )
        args.out_dir.mkdir(parents=True, exist_ok=True)
        (args.out_dir / f"{engine.label}.json").write_text(
            json.dumps(result, indent=2) + "\n", encoding="utf-8"
        )
    results = load_results(args.out_dir)
    if not results:
        raise SystemExit(f"No result files in {args.out_dir}; run `make bench` first.")
    args.results_md.write_text(render(results), encoding="utf-8")
    print(f"wrote {args.results_md} from {', '.join(results)}")


if __name__ == "__main__":
    sys.exit(main())
