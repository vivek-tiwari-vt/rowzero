import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import check_nebius as check  # noqa: E402


def test_vm_setup_uses_private_file_and_never_replaces_keys(tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda _: "https://demo.example.org")
    monkeypatch.setattr(check.getpass, "getpass", lambda _: "example-only-key")
    check.init_config()
    path = tmp_path / ".env.nebius.local"
    assert path.stat().st_mode & 0o777 == 0o600
    original = path.read_text()
    assert "NEBIUS_API_KEY='example-only-key'" in original
    assert len({line.split("=", 1)[1] for line in original.splitlines()}) == 7
    with pytest.raises(SystemExit, match="already exists"):
        check.init_config()
    assert path.read_text() == original
    assert "example-only-key" not in str(capsys.readouterr())


@pytest.mark.parametrize(
    "origin",
    [
        "http://example.org",
        "https://LOCAL.example.org",
        "https://localhost",
        "https://127.0.0.1",
        "https://example.org/",
        "https://example.org:443",
        "https://user@example.org",
    ],
)
def test_refuse_bad_origin_before_requesting_a_key(tmp_path, monkeypatch, origin: str) -> None:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True)
    monkeypatch.setattr("builtins.input", lambda _: origin)
    monkeypatch.setattr(check.getpass, "getpass", lambda _: pytest.fail("unexpected prompt"))
    with pytest.raises(SystemExit, match="SITE_URL"):
        check.init_config()
    assert not (tmp_path / ".env.nebius.local").exists()


@pytest.fixture
def health() -> dict:
    return {
        "status": "ok",
        "gpu_worker": {
            "connected": True,
            "tier": "primary",
            "engine_used": check.CUDA,
            "device_name": "test GPU",
            "vram_mb": 300,
            "checkpoint_store": "s3://test",
        },
        "nebius_token_factory": {
            "connected": True,
            "base_url": check.FACTORY,
            "fast_model": check.LIGHTNING,
            "reasoning_model": check.SUPER,
        },
    }


@pytest.mark.parametrize(
    "part,field,value",
    [
        ("gpu_worker", "connected", False),
        ("gpu_worker", "tier", "fallback"),
        ("gpu_worker", "engine_used", "kumo-tabular-small-cpu"),
        ("gpu_worker", "device_name", ""),
        ("gpu_worker", "vram_mb", 0),
        ("gpu_worker", "checkpoint_store", "memory"),
        ("nebius_token_factory", "connected", False),
        ("nebius_token_factory", "reasoning_model", "other"),
        ("nebius_token_factory", "base_url", "https://example.org/v1"),
    ],
)
def test_healthy_http_alone_does_not_qualify(health: dict, part: str, field: str, value) -> None:
    health[part][field] = value
    with pytest.raises(SystemExit):
        check.check_health(health)


@pytest.mark.parametrize("failure", ["", "cpu", "quantiles", "probability", "no-exam"])
def test_probes_are_read_only_and_require_actual_cuda_scores(health: dict, monkeypatch, failure: str) -> None:
    seen = set()

    def fake(api, method, path, body=None, timeout=None):
        if path == "/health":
            assert method == "GET"
            return health
        if path == "/own-ai/sort-freight-messages/card":
            assert method == "GET"
            return {
                "way": "simple",
                "answers": ["paperwork", "route", "billing"],
                "exam_rows": 0 if failure == "no-exam" else 18,
            }
        assert method == "POST" and path.endswith("/what-if")
        slug = path.split("/")[2]
        seen.add(slug)
        template = json.loads((check.TEMPLATES / f"{slug}.json").read_text())
        assert set(body["row"]).isdisjoint(
            [template["target_column"], template["regression_column"], *template["pii_columns"]]
        )
        probs = dict.fromkeys(template["classes"], 1 / len(template["classes"]))
        if failure == "probability":
            probs[template["classes"][0]] = 5.0
        return {
            "candidates_scored": 1,
            "baseline": {
                "class_probabilities": probs,
                "quantiles": {"p10": 2 if failure == "quantiles" else 0, "p50": 1, "p90": 2},
            },
            "telemetry": {
                "engine_used": "cpu" if failure == "cpu" else check.CUDA,
                "tier": "primary",
                "gpu_device_name": "test GPU",
                "rows_scored": 2,
                "gpu_vram_allocated_mb": 300,
                "gpu_inference_ms": 4,
            },
        }

    monkeypatch.setattr(check, "call", fake)
    if failure:
        with pytest.raises(SystemExit):
            check.probe("http://example.invalid")
    else:
        check.probe("http://example.invalid")
        assert len(seen) == 6
