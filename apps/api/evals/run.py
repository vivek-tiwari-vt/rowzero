import asyncio
import json
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import httpx

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from app.config import Settings
from app.main import create_app
from app.services.gpu_client import GpuClient, Tier
from checkpoint_store import CheckpointStore, MemoryObjects
from evals.harness import V1, CaseResult, load_cases, run_cases, summarise
from server import create_app as create_worker_app
from worker import Worker

REPORTS = Path(__file__).with_name("reports")
NOT_CONNECTED = "Set NEBIUS_API_KEY in .env, then run make eval-llm"


def in_process_gpu() -> GpuClient:
    worker = Worker(CalibratedHybridFallbackEngine(), CheckpointStore(MemoryObjects()))
    transport = httpx.ASGITransport(app=create_worker_app(worker))
    return GpuClient(
        [Tier("primary", httpx.AsyncClient(transport=transport, base_url="http://primary"))],
        score_timeout_s=3.0,
    )


def write_report(results: list[CaseResult], summary: dict, folder: Path) -> Path:
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    report = folder / f"{stamp}.json"
    payload = {"summary": summary, "results": [result.model_dump() for result in results]}
    report.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return report


def print_table(summary: dict) -> None:
    print(f"{'group':<20}{'cases':>6}{'passed':>8}{'accuracy':>10}")
    for name, row in ({"overall": summary["overall"]} | summary["by_group"]).items():
        print(f"{name:<20}{row['cases']:>6}{row['passed']:>8}{row['accuracy']:>10.2f}")
    print(f"tokens: {summary['prompt_tokens']} prompt, {summary['completion_tokens']} completion")
    print(f"cost_usd: {summary['cost_usd']}  models: {summary['models']}")


def print_failures(results: list[CaseResult]) -> None:
    for result in results:
        if not result.passed:
            print(f"FAIL {result.id}: {'; '.join(result.reasons)}")


async def main() -> int:
    with tempfile.TemporaryDirectory() as folder:
        settings = Settings(
            database_url=f"sqlite+aiosqlite:///{Path(folder) / 'eval.db'}",
            rate_limit_forensics_per_15m=10_000,
        )
        app = create_app(settings, gpu=in_process_gpu(), seed_own_ai=False)
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="http://api", timeout=300) as client,
        ):
            health = (await client.get(f"{V1}/health")).json()
            if not health["nebius_token_factory"]["connected"]:
                print(NOT_CONNECTED, file=sys.stderr)
                return 2
            results = await run_cases(client, app, load_cases(settings.datasets_dir))
    summary = summarise(results, settings, health)
    report = write_report(results, summary, REPORTS)
    print_table(summary)
    print_failures(results)
    print(f"report: {report}")
    return 0 if all(result.passed for result in results) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
