#!/usr/bin/env python3
"""
Phase 0 Compliance & Environment Verification Script for RowZero 3.0.
Checks:
1. Mandatory root OSI LICENSE file (Devpost requirement), canonical 202-line Apache-2.0 text.
2. Direct Nebius Token Factory base URL compliance (blocks 3rd-party routers).
3. Live GET /v1/models?verbose=true discovery on Nebius Token Factory when NEBIUS_API_KEY is present.
4. CUDA detection and the NVIDIA structured-data-models (`sdm`) signatures the adapter binds to.
"""

from __future__ import annotations

import importlib.util
import inspect
import json
import os
import re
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
LICENSE_LINES = 202
LICENSE_APPENDIX = "APPENDIX: How to apply the Apache License"
REASONING_SLUG = "nvidia/Nemotron-3.5-Super-VL"
INLINE_COMMENT = re.compile(r"\s+#.*$")


def load_dotenv_simple(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        val = INLINE_COMMENT.sub("", val).strip().strip('"').strip("'")
        os.environ.setdefault(key.strip(), val)


def normalize_slug(slug: str) -> str:
    return re.sub(r"[^a-z0-9]", "", slug.lower())


def check_root_license() -> bool:
    license_file = ROOT_DIR / "LICENSE"
    if not license_file.exists():
        print("[FAIL] Root LICENSE file is missing! Devpost requires an OSI license at /LICENSE.")
        return False
    text = license_file.read_text(encoding="utf-8")
    if "Apache License" not in text or LICENSE_APPENDIX not in text:
        print("[FAIL] Root LICENSE is not the full Apache-2.0 text (APPENDIX section missing).")
        return False
    line_count = len(text.splitlines())
    if line_count != LICENSE_LINES:
        print(
            f"[FAIL] Root LICENSE has {line_count} lines; the canonical Apache-2.0 text has {LICENSE_LINES}."
        )
        return False
    print(f"[PASS] Root OSI LICENSE verified (/LICENSE, Apache-2.0, {line_count} lines).")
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


def fetch_model_ids(base_url: str, api_key: str) -> list[str]:
    paths = ("/models?verbose=true", "/models")
    for path in paths:
        req = urllib.request.Request(
            base_url.rstrip("/") + path,
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError:
            if path == paths[-1]:
                raise
            continue
        return sorted(m["id"] for m in payload.get("data", []) if m.get("id"))
    return []


def probe_nebius_models(base_url: str, api_key: str) -> None:
    if not api_key or api_key.startswith("your_"):
        print("[INFO] NEBIUS_API_KEY not configured yet in .env; skipping live /models probe.")
        return
    try:
        model_ids = fetch_model_ids(base_url, api_key)
    except urllib.error.URLError as exc:
        print(f"[WARN] Could not list models at {base_url}: {exc}")
        return
    nemotron_ids = [m for m in model_ids if "nemotron" in m.lower()]
    print(f"[PASS] Connected to Nebius Token Factory ({len(model_ids)} total models).")
    print(f"       Discovered NVIDIA Nemotron models: {nemotron_ids or model_ids[:8]}")
    wanted = normalize_slug(REASONING_SLUG)
    match = next((m for m in model_ids if normalize_slug(m) == wanted), None)
    if match:
        print(f"[PASS] Primary reasoning + vision model is served: {match}")
    else:
        print(f"[WARN] No served model matches {REASONING_SLUG}; the resolver will fall back (ADR-007).")


def missing_params(func: object, required: tuple[str, ...]) -> list[str]:
    params = inspect.signature(func).parameters  # type: ignore[arg-type]
    return [name for name in required if name not in params]


def check_sdm_signatures() -> bool:
    import sdm  # type: ignore

    problems: list[str] = []
    for attr in ("TableTensor", "infer_stypes", "models"):
        if not hasattr(sdm, attr):
            problems.append(f"sdm.{attr} is missing")
    if hasattr(sdm, "TableTensor") and not hasattr(sdm.TableTensor, "from_pandas"):
        problems.append("sdm.TableTensor.from_pandas is missing")

    def check_model(
        name: str, cls: type, init_params: tuple[str, ...], method: str, method_params: tuple[str, ...]
    ) -> None:
        print(f"[INFO] sdm.models.{name}{inspect.signature(cls.__init__)}")
        for missing in missing_params(cls.__init__, init_params):
            problems.append(f"sdm.models.{name}.__init__ has no `{missing}` parameter")
        for required in dict.fromkeys(("fit", "predict", "clear", method)):
            if not callable(getattr(cls, required, None)):
                problems.append(f"sdm.models.{name}.{required} is missing")
        if callable(getattr(cls, method, None)):
            for missing in missing_params(getattr(cls, method), method_params):
                problems.append(f"sdm.models.{name}.{method} has no `{missing}` parameter")

    if hasattr(sdm, "models"):
        if hasattr(sdm.models, "KumoTabular"):
            check_model(
                "KumoTabular",
                sdm.models.KumoTabular,
                ("task", "size", "device"),
                "fit",
                ("num_estimators", "generator"),
            )
        else:
            problems.append("sdm.models.KumoTabular is missing")
        try:
            tlp_cls = sdm.models.KumoLabsTLP
        except ImportError as exc:
            print(
                f"[INFO] sdm.models.KumoLabsTLP needs its optional extras ({exc}); checked on the GPU worker."
            )
        except AttributeError:
            problems.append("sdm.models.KumoLabsTLP is missing")
        else:
            check_model(
                "KumoLabsTLP",
                tlp_cls,
                ("device",),
                "_forward",
                ("description", "column_descriptions", "class_descriptions"),
            )

    for problem in problems:
        print(f"[FAIL] Upstream signature drift: {problem}")
    if not problems:
        version = getattr(sdm, "__version__", "unknown")
        print(
            f"[PASS] NVIDIA structured-data-models (`sdm` {version}) signatures match the adapter contract."
        )
    return not problems


def probe_gpu_and_packages() -> bool:
    if importlib.util.find_spec("torch") is None:
        print("[INFO] PyTorch not installed in current Python env (expected inside gpu_worker container).")
    else:
        import torch  # type: ignore

        cuda_ok = torch.cuda.is_available()
        dev_name = torch.cuda.get_device_name(0) if cuda_ok else "CPU-only (auto-fallback active)"
        print(f"[INFO] PyTorch {torch.__version__} | CUDA available: {cuda_ok} | Device: {dev_name}")

    if importlib.util.find_spec("sdm") is None:
        print(
            "[INFO] `sdm` (structured-data-models) not installed in current Python env; signature check skipped."
        )
        return True
    return check_sdm_signatures()


def main() -> int:
    print("=== RowZero 3.0 :: Phase 0 Environment & Compliance Audit ===")
    load_dotenv_simple(ROOT_DIR / ".env")
    load_dotenv_simple(ROOT_DIR / ".env.example")

    ok_license = check_root_license()
    base_url = os.environ.get("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1")
    ok_url = check_nebius_url(base_url)
    probe_nebius_models(base_url, os.environ.get("NEBIUS_API_KEY", ""))
    ok_sdm = probe_gpu_and_packages()

    if not (ok_license and ok_url and ok_sdm):
        print("=== Phase 0 Audit FAILED ===")
        return 1
    print("=== Phase 0 Audit PASSED ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
