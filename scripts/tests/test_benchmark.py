import asyncio
import importlib
import sys
import tempfile
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
render = importlib.import_module("benchmark_render")
bench = importlib.import_module("run_reproducible_benchmarks")

from app.config import Settings  # noqa: E402
from app.services.seeder import load_templates  # noqa: E402

DATASETS = SCRIPTS.parent / "datasets"
STATS = {"p50": 2.0, "p95": 3.0, "mean": 2.2, "n": 30}


def system(f1: float, **extra) -> dict:
    return {
        "status": "completed",
        "rows": 150,
        "macro_f1": f1,
        "ece": 0.1,
        "net_saved_usd": 100.0,
        "false_alarms": 5,
        "ms_per_row": 0.5,
        "regimes": {
            "stationary": {"rows": 97, "macro_f1": f1, "ece": 0.1},
            "zero_day": {"rows": 53, "macro_f1": f1, "ece": 0.1},
        },
        "ood_flagged": {"zero_day": 0, "stationary": 0},
        "predicates": ["policy::x>=2"],
        "clauses_not_applied": ["a clause"],
        "override_rows": [{"id": f"V{i}", "split": "validation", "source": "override"} for i in range(4)],
        **extra,
    }


def cell(xgboost: float, ours: float) -> dict:
    return {
        "xgboost": system(xgboost),
        "csv_llm": {"status": "not_run", "reason": render.NO_KEY},
        "rowzero_anchors": system(ours - 0.05),
        "rowzero_policy": system(ours - 0.02),
        "rowzero_policy_overrides": system(ours),
    }


def fixture(xgboost_by_budget: dict[str, float], ours: float = 0.6) -> dict:
    latency = {
        "single_row": {"calls": 30, "wall_ms": STATS, "worker_ms": STATS},
        "sweep": {
            "rows_measured": 15,
            "candidates": {"min": 3, "median": 5.0, "max": 8},
            "wall_ms": STATS,
            "worker_ms": STATS,
        },
        "cold_start": {"fit_ms": 12.0, "sync_wall_ms": 15.0},
        "score_ms_per_row_batched": 0.1,
        "risky_with_candidates_share": 0.5,
        "forensic": {"status": "not_run", "reason": render.NO_KEY},
    }
    return {
        "engine_used": render.ENGINE_FALLBACK,
        "engine": {"device_name": "cpu", "device": "cpu", "reads_policy_text": False},
        "created_utc": "2026-12-21T00:00:00+00:00",
        "git": {
            "commit": "0123456789abcdef",
            "dirty": False,
            "reverts": {
                "per_phase": {"Phase 1": {"commits": 2, "reverts": 0}},
                "total": 0,
                "method": "by subject",
            },
        },
        "versions": {"python": "3.12"},
        "seeds": {"dataset": 1, "xgboost": 0, "engine": 0},
        "rows": {"anchors": 32, "validation": 40, "holdout": 150},
        "budgets": [int(n) for n in xgboost_by_budget],
        "prices": {
            "worker_hourly_usd": 0.0,
            "api_hourly_usd": 0.0,
            "llm_input_usd_per_mtok": 0.0,
            "llm_output_usd_per_mtok": 0.0,
        },
        "token_factory": {"status": "not connected"},
        "templates": {
            "demo": {
                "cells": {n: cell(value, ours) for n, value in xgboost_by_budget.items()},
                "latency": latency,
            }
        },
    }


def test_unrun_cells_print_their_reason_and_every_table_names_its_engine() -> None:
    text = render.render({render.ENGINE_FALLBACK: fixture({"4": 0.2, "8": 0.3})})
    assert render.NO_KEY in text
    assert "not run: needs the Nebius GPU session" in text
    assert "not run: no result file for this tier (run `make bench-kumo`)" in text
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if line.startswith(("| Template", "| System", "| Number")):
            caption = next(earlier for earlier in reversed(lines[:index]) if earlier.strip())
            assert "engine_used: `cpu-dev-fallback`" in caption, caption


def test_findings_say_so_when_xgboost_wins_and_when_the_drift_score_flags_nothing() -> None:
    result = fixture({"4": 0.2, "8": 0.9, "16": 0.9})
    text = "\n".join(render.findings(result))
    assert (
        "XGBoost is ahead in: demo at N=8 (0.900 against 0.600); demo at N=16 (0.900 against 0.600)" in text
    )
    assert "N=8: demo" in text
    assert "flagged no zero-day row" in text and "O-16" in text
    assert "does not read the policy text" in text


def test_same_budget_finding_counts_policy_against_xgboost() -> None:
    text = "\n".join(render.findings(fixture({"4": 0.2, "8": 0.58, "16": 0.9})))
    assert (
        "With the same N labelled rows as XGBoost, RowZero (anchors + policy) is ahead of XGBoost on Macro-F1 "
        "in 1 of 3 template-and-budget cells, within 0.01 (a tie) in 1, and behind in 1; mean Macro-F1 by "
        "budget, N=4 0.580 against XGBoost 0.200; N=8 0.580 against XGBoost 0.580; N=16 0.580 against XGBoost 0.900."
    ) in text
    assert "(N+4 against N)" in text


def test_findings_say_when_xgboost_never_catches_up() -> None:
    text = "\n".join(render.findings(fixture({"4": 0.1, "8": 0.2})))
    assert "never within the budgets run: demo" in text
    assert "XGBoost is ahead in" not in text


def test_reverts_are_counted_by_the_phase_they_lead_into() -> None:
    log = "\x1e".join(
        [
            "Baseline\x1f",
            "Phase 1: storage\x1f",
            'Revert "Phase 1"\x1f',
            "Tidy\x1fThis reverts commit abc.",
            "Phase 2: worker\x1f",
            "Docs\x1f",
        ]
    )
    counted = bench.count_reverts(log)["per_phase"]
    assert counted == {
        "Phase 1": {"commits": 2, "reverts": 0},
        "Phase 2": {"commits": 3, "reverts": 2},
        bench.AFTER_LAST: {"commits": 1, "reverts": 0},
    }


def test_override_rows_are_validation_rows_and_never_holdout_rows() -> None:
    for template in load_templates(DATASETS):
        id_column = template.id_column
        validation = {row[id_column] for row in template.validation}
        holdout = {row[id_column] for row in template.holdout}
        assert validation and holdout and not validation & holdout, template.slug


def test_the_override_picker_takes_wrong_predictions_first_and_only_from_what_it_is_given() -> None:
    class Row:
        def __init__(self, name: str, label: str) -> None:
            self.external_row_id, self.ground_truth_label = name, label

    rows = [Row("a", "x"), Row("b", "y"), Row("c", "x"), Row("d", "y"), Row("e", "x")]
    picked = bench.pick_overrides(rows, ["x", "x", "y", "y", "x"], 4)
    assert [row.external_row_id for row in picked] == ["b", "c", "a", "d"]


def test_one_tiny_cell_gives_the_same_quality_twice_and_never_scores_its_override_rows() -> None:
    slug = "saas_churn_guard"

    def run() -> dict:
        with tempfile.TemporaryDirectory() as scratch:
            settings = Settings(
                _env_file=None,
                database_url=f"sqlite+aiosqlite:///{scratch}/bench.db",
                datasets_dir=DATASETS,
            )
            engine = bench.build_engine(render.ENGINE_FALLBACK)
            return asyncio.run(bench.run_benchmark(engine, settings, [slug], (4,), use_llm=False))

    def quality(result: dict) -> dict:
        timings = {"ms_per_row", "fit_ms"}
        return {
            system: {key: value for key, value in entry.items() if key not in timings}
            for system, entry in result["templates"][slug]["cells"]["4"].items()
        }

    first, second = run(), run()
    assert quality(first) == quality(second)
    template = next(item for item in load_templates(DATASETS) if item.slug == slug)
    holdout = {row[template.id_column] for row in template.holdout}
    taught = first["templates"][slug]["cells"]["4"]["rowzero_policy_overrides"]["override_rows"]
    assert len(taught) == bench.OVERRIDES
    assert not {row["id"] for row in taught} & holdout


def test_the_nvidia_tiers_refuse_to_start_in_a_process_that_has_torch(monkeypatch) -> None:
    monkeypatch.delitem(sys.modules, "torch", raising=False)
    bench.refuse_torch()
    monkeypatch.setitem(sys.modules, "torch", object())
    with pytest.raises(SystemExit, match="make bench-kumo"):
        bench.refuse_torch()


def test_the_latency_table_says_how_the_worker_was_reached() -> None:
    def caption(**engine) -> str:
        result = fixture({"4": 0.2})
        result["engine"] |= engine
        return render.table_two(result)

    assert "no network" in caption(transport="in-process")
    assert "one loopback HTTP hop" in caption(transport="loopback-http")
    assert "no network" not in caption(transport="loopback-http")
    assert "no network" in caption()


def test_a_rowzero_column_that_falls_when_the_budget_doubles_is_called_out() -> None:
    result = fixture({"4": 0.2, "8": 0.2, "16": 0.2})
    cells = result["templates"]["demo"]["cells"]
    cells["4"]["rowzero_anchors"]["macro_f1"] = 0.543
    cells["8"]["rowzero_anchors"]["macro_f1"] = 0.223
    text = render.doubling_finding(result)
    assert "RowZero (anchors only) 0.543 at N=4 against 0.223 at N=8" in text
    assert "N=16" not in text
    assert render.doubling_finding(fixture({"4": 0.2, "8": 0.2})).startswith("No RowZero column")
    assert any(text in line for line in render.findings(result))
