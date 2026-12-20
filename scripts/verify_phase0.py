#!/usr/bin/env python3
"""
Phase 0 Compliance & Environment Verification Script for RowZero 3.0.
Checks:
1. Mandatory root OSI LICENSE file (Devpost requirement).
2. Direct Nebius Token Factory base URL compliance (blocks 3rd-party routers).
3. Live GET /v1/models discovery on Nebius Token Factory when NEBIUS_API_KEY is present.
4. Local/Cloud CUDA GPU detection and NVIDIA structured-data-models availability.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parents[1]
FORBIDDEN_ROUTERS = {
    "openrouter.ai",
    "api.together.xyz",
    "together.xyz",
    "api.fireworks.ai",
    "fireworks.ai",
    "api.groq.com",
    "api.perplexity.ai",
}


def load_dotenv_simple(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


def check_root_license() -> bool:
    license_file = ROOT_DIR / "LICENSE"
    if not license_file.exists():
        print("[FAIL] Root LICENSE file is missing! Devpost requires an OSI license at /LICENSE.")
        return False
    text = license_file.read_text(encoding="utf-8")
    if "Apache License" not in text and "MIT License" not in text and "Mozilla Public License" not in text:
        print("[FAIL] Root LICENSE does not appear to contain a standard OSI license text.")
        return False
    print("[PASS] Root OSI LICENSE verified (/LICENSE).")
    return True


def check_nebius_url(base_url: str) -> bool:
    parsed = urlparse(base_url)
    host = (parsed.hostname or "").lower()
    if any(host == bad or host.endswith("." + bad) for bad in FORBIDDEN_ROUTERS):
        print(f"[FAIL] Forbidden third-party LLM router detected in NEBIUS_BASE_URL: {host}")
        return False
    if not (host.endswith(".nebius.com") or host.endswith(".nebius.cloud") or host == "nebius.com"):
        print(f"[FAIL] NEBIUS_BASE_URL ({base_url}) is not an official Nebius host.")
        return False
    print(f"[PASS] Direct Nebius Token Factory endpoint verified: {base_url}")
    return True


def probe_nebius_models(base_url: str, api_key: str) -> None:
    if not api_key or api_key.startswith("your_"):
        print("[INFO] NEBIUS_API_KEY not configured yet in .env; skipping live /models probe.")
        return
    url = base_url.rstrip("/") + "/models"
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            model_ids = sorted(m.get("id", "") for m in payload.get("data", []) if m.get("id"))
            nemotron_ids = [m for m in model_ids if "nemotron" in m.lower()]
            print(f"[PASS] Connected to Nebius Token Factory ({len(model_ids)} total models).")
            print(f"       Discovered NVIDIA Nemotron models: {nemotron_ids or model_ids[:8]}")
    except urllib.error.URLError as exc:
        print(f"[WARN] Could not reach {url}: {exc}")


def probe_gpu_and_packages() -> None:
    torch_spec = importlib.util.find_spec("torch")
    if torch_spec is None:
        print("[INFO] PyTorch not installed in current Python env (expected inside gpu_worker container).")
    else:
        import torch  # type: ignore

        cuda_ok = torch.cuda.is_available()
        dev_name = torch.cuda.get_device_name(0) if cuda_ok else "CPU-only (auto-fallback active)"
        print(f"[INFO] PyTorch {torch.__version__} | CUDA available: {cuda_ok} | Device: {dev_name}")

    for pkg in ("kumo_tabular", "tlp", "structured_data_models"):
        found = importlib.util.find_spec(pkg) is not None
        if found:
            print(f"[PASS] Detected NVIDIA tabular foundation package: {pkg}")


def main() -> int:
    print("=== RowZero 3.0 :: Phase 0 Environment & Compliance Audit ===")
    load_dotenv_simple(ROOT_DIR / ".env")
    load_dotenv_simple(ROOT_DIR / ".env.example")

    ok_license = check_root_license()
    base_url = os.environ.get("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1")
    ok_url = check_nebius_url(base_url)
    probe_nebius_models(base_url, os.environ.get("NEBIUS_API_KEY", ""))
    probe_gpu_and_packages()

    if not (ok_license and ok_url):
        print("=== Phase 0 Audit FAILED ===")
        return 1
    print("=== Phase 0 Audit PASSED ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
