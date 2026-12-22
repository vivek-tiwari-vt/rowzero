#!/usr/bin/env python3
"""Measures how often the Delta-EV optimizer finds a worthwhile action on each CPU engine tier.

It runs the real API (lifespan seeding, /score, masking, scoring, counterfactual ranking) in process in
front of a real worker, scores every stream row of the six seeded workspaces and counts. It reads numbers;
it never tunes a lever cost or a threshold. Results go to docs/measurements/delta_ev_coverage.json; an
engine that was not run keeps the numbers of its previous run in that file.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import tempfile
import time
from collections import Counter
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from adapters.tabular_foundation import Engine, KumoEngine, sdm_available
from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.models.entities import Policy, Workspace, WorkspaceRow
from app.services.gpu_client import GpuClient, Tier
from checkpoint_store import CheckpointStore, MemoryObjects
from server import create_app as create_worker_app
from worker import Worker

BATCH = 64
OUTPUT = REPO_ROOT / "docs" / "measurements" / "delta_ev_coverage.json"
ENGINES = ("cpu-dev-fallback", "kumo-tabular-small-cpu")


def share(count: int, total: int) -> float | None:
    return round(count / total, 4) if total else None


def median(values: list[float]) -> float | None:
    return round(statistics.median(values), 4) if values else None


def summarise(
    decisions: list[dict[str, Any]], zero_day: list[bool], risk_threshold: float, wall_s: float
) -> dict[str, Any]:
    risky = [d for d in decisions if 1 - d["p_safe"] >= risk_threshold and d["value_at_risk_usd"] > 0]
    acted = [d for d in risky if d["recommended_action"] is not None]
    gains = [d["recommended_action"]["delta_ev_usd"] for d in acted]
    zero = [d for d, flag in zip(decisions, zero_day, strict=True) if flag]
    normal = [d for d, flag in zip(decisions, zero_day, strict=True) if not flag]
    zero_risky = [d for d in zero if d in risky]
    return {
        "rows": len(decisions),
        "risky_rows": len(risky),
        "risky_with_action": len(acted),
        "risky_with_action_share": share(len(acted), len(risky)),
        "execution_status": dict(Counter(d["execution_status"] for d in decisions)),
        "delta_ev_median_usd": median(gains),
        "delta_ev_max_usd": round(max(gains), 4) if gains else None,
        "zero_day_rows": len(zero),
        "zero_day_risky_share": share(len(zero_risky), len(zero)),
        "zero_day_ood_share": share(sum(d["is_ood"] for d in zero), len(zero)),
        "zero_day_ood_score_median": median([d["ood_score"] for d in zero]),
        "normal_ood_share": share(sum(d["is_ood"] for d in normal), len(normal)),
        "mean_gpu_latency_ms": round(statistics.fmean(d["gpu_latency_ms"] for d in decisions), 2),
        "wall_s": round(wall_s, 1),
        "engine_labels_reported": sorted({d["engine_used"] for d in decisions}),
    }


async def measure_engine(engine: Engine, rows_limit: int | None) -> dict[str, Any]:
    worker = Worker(engine, CheckpointStore(MemoryObjects()))
    transport = httpx.ASGITransport(app=create_worker_app(worker))
    gpu = GpuClient(
        [Tier("primary", httpx.AsyncClient(transport=transport, base_url="http://primary"))],
        score_timeout_s=600.0,
    )
    with tempfile.TemporaryDirectory() as scratch:
        settings = Settings(
            _env_file=None,
            database_url=f"sqlite+aiosqlite:///{scratch}/rowzero.db",
            rate_limit_scores_per_15m=1_000_000,
        )
        app = create_app(settings, gpu=gpu, seed_own_ai=False)
        results: dict[str, Any] = {}
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://api", timeout=None
            ) as api,
        ):
            async with app.state.sessions() as session:
                workspaces = list(await session.scalars(select(Workspace).order_by(Workspace.slug)))
                for workspace in workspaces:
                    policy = await session.scalar(
                        select(Policy).where(Policy.workspace_id == workspace.id, Policy.is_active)
                    )
                    stream = list(
                        await session.scalars(
                            select(WorkspaceRow)
                            .where(WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == "stream")
                            .order_by(WorkspaceRow.position)
                        )
                    )
                    if rows_limit:
                        stream = stream[-rows_limit:]
                    started = time.perf_counter()
                    decisions: list[dict[str, Any]] = []
                    for start in range(0, len(stream), BATCH):
                        chunk = [row.masked_payload for row in stream[start : start + BATCH]]
                        response = await api.post(
                            f"/api/v1/workspaces/{workspace.slug}/score", json={"rows": chunk}
                        )
                        response.raise_for_status()
                        decisions.extend(response.json()["decisions"])
                    results[workspace.slug] = summarise(
                        decisions,
                        [row.is_zero_day for row in stream],
                        policy.risk_threshold,
                        time.perf_counter() - started,
                    )
                    print(f"  {workspace.slug}: {len(decisions)} rows scored", flush=True)
    return results


def table(engine: str, results: dict[str, Any]) -> str:
    def cell(value: Any, spec: str = "") -> str:
        return "-" if value is None else format(value, spec)

    header = (
        f"{'workspace':<24}{'rows':>5}{'risky':>6}{'acted':>6}{'share':>7}{'medEV':>9}{'maxEV':>9}"
        f"{'zd':>4}{'zdRisk':>7}{'zdOOD':>6}{'zdMedOOD':>9}{'nOOD':>6}{'ms/row':>8}{'wall_s':>8}"
    )
    lines = [f"== {engine} ==", header]
    for slug, r in results.items():
        lines.append(
            f"{slug:<24}{r['rows']:>5}{r['risky_rows']:>6}{r['risky_with_action']:>6}"
            f"{cell(r['risky_with_action_share'], '.2f'):>7}{cell(r['delta_ev_median_usd'], '.2f'):>9}"
            f"{cell(r['delta_ev_max_usd'], '.2f'):>9}{r['zero_day_rows']:>4}"
            f"{cell(r['zero_day_risky_share'], '.2f'):>7}{cell(r['zero_day_ood_share'], '.2f'):>6}"
            f"{cell(r['zero_day_ood_score_median'], '.2f'):>9}{cell(r['normal_ood_share'], '.2f'):>6}"
            f"{r['mean_gpu_latency_ms']:>8.1f}{r['wall_s']:>8.1f}"
        )
        lines.append(f"{'':<24}status {r['execution_status']} labels {r['engine_labels_reported']}")
    return "\n".join(lines)


def build(name: str) -> Engine:
    return CalibratedHybridFallbackEngine() if name == "cpu-dev-fallback" else KumoEngine(cuda=False)


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--rows", type=int, default=None, help="only the last N stream rows of each workspace"
    )
    parser.add_argument("--engines", default=",".join(ENGINES), help="comma list of engine labels")
    args = parser.parse_args()
    names = [name.strip() for name in args.engines.split(",") if name.strip()]
    unknown = set(names) - set(ENGINES)
    if unknown:
        raise SystemExit(f"Unknown engine(s) {sorted(unknown)}; choose from {list(ENGINES)}.")

    report = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {"engines": {}}
    for name in names:
        if name == "kumo-tabular-small-cpu" and not sdm_available():
            print("skipping kumo-tabular-small-cpu: `sdm` (structured-data-models) is not importable")
            continue
        print(f"measuring {name} (rows: {args.rows or 'all stream rows'})", flush=True)
        results = await measure_engine(build(name), args.rows)
        report["engines"][name] = {
            "measured_at_utc": datetime.now(UTC).isoformat(timespec="seconds"),
            "stream_rows_per_workspace": args.rows or "all",
            "workspaces": results,
        }
        print(table(name, results), flush=True)
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(json.dumps(report, indent=2) + "\n")
    print(f"wrote {OUTPUT}")


if __name__ == "__main__":
    asyncio.run(main())
