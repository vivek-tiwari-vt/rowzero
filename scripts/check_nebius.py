"""Validate the merged judge stack or request six read-only predictions through its web proxy."""

import argparse
import getpass
import json
import math
import os
import re
import secrets
import sys
from pathlib import Path
from urllib.parse import urlsplit

from seed_demo import TEMPLATES, ApiError, call

CUDA = "kumo-tlp+kumo-tabular-large-cuda"
FACTORY = "https://api.tokenfactory.nebius.com/v1"
SUPER = "nvidia/Nemotron-3.5-Super-VL"
LIGHTNING = "nvidia/Nemotron-3_5-Lightning"


def require(condition: object, message: str) -> None:
    if not condition:
        raise SystemExit(message)


def check_origin(origin: str) -> None:
    url = urlsplit(origin)
    require(
        url.scheme == "https"
        and url.hostname
        and url.username is None
        and url.password is None
        and url.port != 443
        and re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", url.hostname)
        and origin == f"https://{url.netloc.lower()}"
        and url.hostname not in ("localhost", "127.0.0.1", "::1"),
        "SITE_URL must be the public HTTPS origin, without credentials, path or trailing slash.",
    )


def init_config() -> None:
    """Create credentials only once. Existing volumes rely on these exact values."""
    path = Path(".env.nebius.local")
    require(not path.exists(), "A VM configuration already exists. Keep it with its volumes.")
    require(sys.stdin.isatty(), "Use an interactive terminal on the VM for setup.")
    origin = input("HTTPS origin > ").strip()
    check_origin(origin)
    key = getpass.getpass("Token Factory key > ").strip()
    require(key and not re.search(r"['\\\s]", key), "Enter a valid single-line Token Factory key.")
    # Create with restricted permissions even when the account has a permissive umask.
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        print(f"SITE_URL='{origin}'", file=out)
        print(f"NEBIUS_API_KEY='{key}'", file=out)
        for name in ("POSTGRES_PASSWORD", "WORKER_TOKEN", "PII_HASH_SECRET", "S3_SECRET_ACCESS_KEY"):
            print(f"{name}={secrets.token_hex(24)}", file=out)
        print(f"S3_ACCESS_KEY_ID={secrets.token_hex(10)}", file=out)


def check_config(config: dict) -> None:
    """Check the resolved values without echoing Compose output, which includes credentials."""
    services = config["services"]
    api = services["api"]["environment"]
    worker = services["gpu_worker"]
    web = services["web"]["build"]["args"]
    check_origin(web["SITE_URL"])
    require(
        web["REQUIRE_HTTPS"] == "true"
        and web["SITE_URL"] == api["CORS_ORIGINS"]
        and api["BUNDLED_DEMO_SORTER"] == "true",
        "The web and API must share one public HTTPS origin with the bundled sorter enabled.",
    )
    require(
        all(p.get("host_ip") == "127.0.0.1" for s in services.values() for p in s.get("ports", [])),
        "Expose only the HTTPS proxy. Bind every container port to loopback.",
    )
    require(
        re.fullmatch(r"[A-Za-z0-9_-]{20,}", services["postgres"]["environment"]["POSTGRES_PASSWORD"]),
        "Use at least 20 URL-safe letters, digits, underscores or hyphens for POSTGRES_PASSWORD.",
    )
    require(
        len(api["WORKER_TOKEN"].strip()) >= 32
        and len(api["PII_HASH_SECRET"].strip()) >= 32
        and len(api["S3_SECRET_ACCESS_KEY"].strip()) >= 20
        and len({api["WORKER_TOKEN"], api["PII_HASH_SECRET"], api["S3_SECRET_ACCESS_KEY"]}) == 3
        and api["S3_SECRET_ACCESS_KEY"] != "rowzero_local_secret",
        "Generate separate random worker, PII and object storage secrets for this VM.",
    )
    devices = worker["deploy"]["resources"]["reservations"]["devices"]
    require(
        worker["build"]["dockerfile"] == "Dockerfile.cuda"
        and len(devices) == 1
        and devices[0]["driver"] == "nvidia"
        and devices[0]["count"] == 1
        and "gpu" in devices[0]["capabilities"]
        and worker["environment"]["GPU_EXECUTION_BACKEND"] == "cuda"
        and not api["GPU_WORKER_FALLBACK_URL"]
        and api["WORKER_TOKEN"] == worker["environment"]["WORKER_TOKEN"]
        and "NEBIUS_API_KEY" not in worker["environment"],
        "Expected an authenticated CUDA worker with no fallback or Token Factory key.",
    )
    require(
        api["NEBIUS_BASE_URL"] == FACTORY
        and api["NEBIUS_REASONING_MODEL_ID"] == SUPER
        and api["NEBIUS_FAST_MODEL_ID"] == LIGHTNING
        and api["NEBIUS_API_KEY"].strip(),
        "Use the direct Token Factory endpoint and the two configured NVIDIA models.",
    )
    require(
        not api["NEBIUS_PROJECT_ID"]
        and not api["NEBIUS_IAM_TOKEN"]
        and not api["NEBIUS_PRIVATE_KEY_PATH"]
        and all(
            float(api[key]) == 0
            for key in (
                "GPU_SPEND_LIMIT_USD",
                "TOKEN_SPEND_LIMIT_USD_PER_DAY",
                "ARENA_SPEND_LIMIT_USD_PER_DAY",
            )
        )
        and 0 < float(api["LLM_SPEND_LIMIT_USD_PER_DAY"]) <= 0.10,
        "Judge profile requires no rental credentials, only the report allowance (at most $0.10/day).",
    )


def check_health(health: dict) -> None:
    worker, factory = health["gpu_worker"], health["nebius_token_factory"]
    require(
        health["status"] == "ok"
        and worker["connected"]
        and worker["tier"] == "primary"
        and worker["engine_used"] == CUDA
        and worker["device_name"]
        and (worker["vram_mb"] or 0) > 0
        and (worker["checkpoint_store"] or "").startswith("s3://"),
        "Primary CUDA worker, device, VRAM or S3-compatible checkpoint storage missing.",
    )
    require(
        factory["connected"]
        and factory["base_url"].rstrip("/") == FACTORY
        and factory["reasoning_model"] == SUPER
        and factory["fast_model"] == LIGHTNING,
        "Check direct Token Factory access and model selection.",
    )


def probe(api: str) -> None:
    """A what-if request exercises authorization, sync, prediction and rescore without starting a fix."""
    check_health(call(api, "GET", "/health"))
    card = call(api, "GET", "/own-ai/sort-freight-messages/card")
    require(
        card["way"] == "simple"
        and card["exam_rows"] > 0
        and set(card["answers"]) == {"paperwork", "route", "billing"},
        "The bundled freight sorter is unavailable or has no exam.",
    )
    templates = json.loads((TEMPLATES / "manifest.json").read_text())["templates"]
    require(len(templates) == 6, "Expected all six sample businesses.")
    for entry in templates:
        slug = entry["slug"]
        template = json.loads((TEMPLATES / f"{slug}.json").read_text())
        dropped = {template["target_column"], template["regression_column"], *template["pii_columns"]}
        row = {k: v for k, v in template["validation"][0].items() if k not in dropped}
        path = f"/workspaces/{slug}/what-if"
        reply = call(api, "POST", path, {"row": row}, timeout=150)
        scoring = reply["telemetry"]
        require(
            scoring["engine_used"] == CUDA
            and scoring["tier"] == "primary"
            and scoring["gpu_device_name"]
            and scoring["gpu_vram_allocated_mb"] > 0
            and reply["candidates_scored"] > 0
            and scoring["rows_scored"] > 1,
            f"{slug} did not rescore on the primary CUDA engine.",
        )
        baseline = reply["baseline"]
        probabilities = baseline["class_probabilities"]
        require(
            set(probabilities) == set(template["classes"])
            and all(0 <= p <= 1 for p in probabilities.values())
            and math.isclose(sum(probabilities.values()), 1, abs_tol=1e-4),
            f"{slug} returned invalid probabilities.",
        )
        if template["regression_column"]:
            q = baseline["quantiles"]
            require(q and q["p10"] <= q["p50"] <= q["p90"], f"{slug} returned invalid quantiles.")
        print(slug, scoring["engine_used"], scoring["gpu_device_name"], scoring["gpu_inference_ms"], "ms")
    print("Six CUDA probes passed. Token Factory listing only. Run the NVIDIA evaluation separately.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--config", action="store_true", help="read resolved Compose JSON from stdin")
    mode.add_argument("--init", action="store_true", help="prepare the VM environment in the current folder")
    parser.add_argument("--api", default="http://127.0.0.1:3000/api/v1")
    args = parser.parse_args()
    try:
        if args.init:
            init_config()
        elif args.config:
            check_config(json.load(sys.stdin))
            print("Judge configuration checked. No live connection or billing check made.")
        else:
            probe(args.api.rstrip("/"))
    except ApiError as error:
        sys.exit(f"RowZero returned HTTP {error.status}. Inspect the service logs.")
    except (KeyError, ValueError, TypeError, OSError, IndexError):
        sys.exit("Missing or invalid configuration, fixture or API response. Check the deployment.")


if __name__ == "__main__":
    main()
