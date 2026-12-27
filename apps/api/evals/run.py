import argparse
import asyncio
import json
import math
import os
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import httpx

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from app.config import Settings
from app.main import create_app
from app.services.gpu_client import GpuClient, Tier
from app.services.own_ai.prices import token_prices
from checkpoint_store import CheckpointStore, MemoryObjects
from evals.harness import V1, CaseResult, load_cases, run_cases, summarise
from server import create_app as create_worker_app
from worker import Worker

REPORTS = Path(__file__).with_name("reports")
NOT_CONNECTED = "Token Factory is not connected. Check NEBIUS_API_KEY and rerun this command."
NVIDIA_MODEL = "nvidia/Nemotron-3.5-Super-VL"
TOKEN_FACTORY_URLS = {
    "https://api.tokenfactory.nebius.com/v1",
    "https://api.tokenfactory.us-central1.nebius.com/v1",
    "https://api.tokenfactory.eu-west1.nebius.com/v1",
}


class EvalSettings(Settings):
    """The empty evaluation database must never reconcile the host's rentals or run its integrations."""

    @classmethod
    def settings_customise_sources(
        cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings
    ):
        def token_factory_only() -> dict:
            allowed = {
                "nebius_api_key",
                "nebius_base_url",
                "nebius_fast_model_id",
                "nebius_reasoning_model_id",
                "llm_spend_limit_usd_per_day",
                "llm_input_usd_per_mtok",
                "llm_output_usd_per_mtok",
            }
            return {k: v for k, v in (dotenv_settings() | env_settings()).items() if k in allowed}

        return init_settings, token_factory_only


def in_process_gpu() -> GpuClient:
    worker = Worker(CalibratedHybridFallbackEngine(), CheckpointStore(MemoryObjects()))
    transport = httpx.ASGITransport(app=create_worker_app(worker))
    # The worker itself reads this process variable. ASGITransport never sends it over a network.
    token = os.environ.get("WORKER_TOKEN", "")
    headers = {"authorization": f"Bearer {token}"} if token else None
    client = httpx.AsyncClient(transport=transport, base_url="http://primary", headers=headers)
    return GpuClient([Tier("primary", client)], score_timeout_s=3.0)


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
    print(f"estimated cost_usd: {summary['cost_usd']}  models: {summary['models']}")


def print_failures(results: list[CaseResult]) -> None:
    for result in results:
        if not result.passed:
            print(f"FAIL {result.id}: {'; '.join(result.reasons)}")


async def main(*, require_nvidia: bool = False) -> int:
    required_model = NVIDIA_MODEL if require_nvidia else None
    with tempfile.TemporaryDirectory() as folder:
        settings = EvalSettings(
            database_url=f"sqlite+aiosqlite:///{Path(folder) / 'eval.db'}",
            rate_limit_forensics_per_15m=10_000,
            heartbeat_s=0,
        )
        if str(httpx.URL(settings.nebius_base_url)).rstrip("/") not in TOKEN_FACTORY_URLS:
            print("Use a direct Nebius Token Factory /v1 endpoint.", file=sys.stderr)
            return 2
        limit = settings.llm_spend_limit_usd_per_day
        if not math.isfinite(limit) or limit <= 0:
            print("A finite, positive Token Factory spending limit is required.", file=sys.stderr)
            return 2
        if require_nvidia:
            settings.llm_spend_limit_usd_per_day = min(limit, 1.0)
            prices = token_prices(NVIDIA_MODEL)
            if not prices:
                print(f"No prices available for {NVIDIA_MODEL}.", file=sys.stderr)
                return 2
            settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok = prices
        elif any(
            not math.isfinite(p) or p < 0
            for p in (settings.llm_input_usd_per_mtok, settings.llm_output_usd_per_mtok)
        ):
            print("Token Factory prices must be finite and nonnegative.", file=sys.stderr)
            return 2
        cases = load_cases(settings.datasets_dir)
        if not cases:
            print("No evaluation cases.", file=sys.stderr)
            return 2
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
            if required_model and (
                health["nebius_token_factory"]["reasoning_model"] != required_model
                or required_model not in app.state.llm.listed_models
            ):
                print(f"Token Factory must list and select {required_model}.", file=sys.stderr)
                return 2
            results = await run_cases(client, app, cases)
            if [r.id for r in results] != [c.id for c in cases]:
                print("The evaluation did not return all cases.", file=sys.stderr)
                return 1
    if required_model:
        for result in results:
            if result.passed and not result.confirms(required_model):
                result.passed = False
                result.reasons.append(f"Not every completion confirmed {required_model}.")
    summary = summarise(results, settings, health)
    summary["required_model"] = required_model
    summary["token_factory_url"] = settings.nebius_base_url
    summary["estimated_limit_usd"] = settings.llm_spend_limit_usd_per_day
    report = write_report(results, summary, REPORTS)
    print_table(summary)
    print_failures(results)
    print(f"report: {report}")
    return 0 if all(result.passed for result in results) else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run billable Token Factory evaluations on bundled data.")
    parser.add_argument(
        "--require-nvidia", action="store_true", help=f"Require {NVIDIA_MODEL} on every reply."
    )
    sys.exit(asyncio.run(main(require_nvidia=parser.parse_args().require_nvidia)))
