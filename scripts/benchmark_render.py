"""Renders docs/BENCHMARK_RESULTS.md from the per-engine JSON files that run_reproducible_benchmarks.py writes.

Everything in the markdown, findings included, is computed here from the raw per-cell results. Nothing is typed by hand.
"""

import json
import statistics
from pathlib import Path
from typing import Any

ENGINE_FALLBACK = "cpu-dev-fallback"
ENGINE_CPU = "kumo-tabular-small-cpu"
ENGINE_CUDA = "kumo-tlp+kumo-tabular-large-cuda"
ENGINES = (ENGINE_FALLBACK, ENGINE_CPU, ENGINE_CUDA)
NOT_RUN_ENGINE = {
    ENGINE_FALLBACK: "not run: no result file for this tier (run `make bench`)",
    ENGINE_CPU: "not run: no result file for this tier (run `make bench-kumo`)",
    ENGINE_CUDA: "not run: needs the Nebius GPU session",
}
NO_KEY = "not run: no Token Factory key"
SYSTEMS = (
    ("xgboost", "Cold-start XGBoost"),
    ("csv_llm", "Naive CSV-in-prompt LLM"),
    ("rowzero_anchors", "RowZero (anchors only)"),
    ("rowzero_policy", "RowZero (anchors + policy), diagnostic"),
    ("rowzero_policy_overrides", "RowZero (anchors + policy + 4 active overrides)"),
)
TIE = 0.01
PER = 10_000
IN_PROCESS, LOOPBACK = "in-process", "loopback-http"
PATH_OF = {
    IN_PROCESS: "`GpuClient` to the in-process worker app, no network",
    LOOPBACK: "`GpuClient` to the GPU worker, a separate process on this machine reached over loopback HTTP, so "
    "every end-to-end figure includes one loopback HTTP hop",
}


def load_results(folder: Path) -> dict[str, dict[str, Any]]:
    found = {}
    for path in sorted(folder.glob("*.json")):
        result = json.loads(path.read_text(encoding="utf-8"))
        found[result["engine_used"]] = result
    return found


def table(headers: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join(" --- " for _ in headers) + "|"]
    lines += ["| " + " | ".join(row) + " |" for row in rows]
    return "\n".join(lines)


def done(entry: dict[str, Any]) -> bool:
    return entry["status"] == "completed"


def quality(entry: dict[str, Any]) -> str:
    return f"{entry['macro_f1']:.3f} / {entry['ece']:.3f}" if done(entry) else entry["reason"]


def pair(stats: dict[str, Any] | None, reason: str = "not measured") -> str:
    return f"{stats['p50']:.1f} / {stats['p95']:.1f}" if stats else reason


def cells(result: dict[str, Any]):
    for slug, template in result["templates"].items():
        for budget in sorted(template["cells"], key=int):
            yield slug, int(budget), template["cells"][budget]


def mean(values: list[float]) -> float | None:
    return statistics.fmean(values) if values else None


def budgets_of(result: dict[str, Any]) -> list[int]:
    return sorted({budget for _, budget, _ in cells(result)})


def table_one(result: dict[str, Any]) -> str:
    engine = result["engine_used"]
    headers = ["Template", "N", *(f"{label} (F1 / ECE)" for _, label in SYSTEMS)]
    rows = [
        [slug, str(budget), *(quality(cell[key]) for key, _ in SYSTEMS)]
        for slug, budget, cell in cells(result)
    ]
    for budget in budgets_of(result):
        row = [f"**mean over {len(result['templates'])} template(s)**", str(budget)]
        for key, _ in SYSTEMS:
            entries = [cell[key] for _, n, cell in cells(result) if n == budget]
            if all(done(entry) for entry in entries):
                row.append(
                    f"{mean([e['macro_f1'] for e in entries]):.3f} / {mean([e['ece'] for e in entries]):.3f}"
                )
            else:
                row.append(next(e["reason"] for e in entries if not done(e)))
        rows.append(row)
    return (
        f"**Table 1, Macro-F1 / ECE on the 150-row holdout. engine_used: `{engine}`** "
        "(XGBoost and the LLM lane do not use the engine; they are repeated per file so each file stands alone).\n\n"
        + table(headers, rows)
    )


def table_two(result: dict[str, Any]) -> str:
    engine = result["engine_used"]
    unit = (
        "wall-clock ms on CPU" if result["engine"]["device"] == "cpu" else "wall-clock ms on the GPU worker"
    )
    headers = [
        "Template",
        f"Single-row score, end to end ({unit}) P50 / P95",
        "Single-row score, worker-reported P50 / P95",
        "What-if candidates per risky row (min / median / max)",
        "Batched sweep, end to end P50 / P95",
        "Batched sweep, worker-reported P50 / P95",
        "Forensic brief P50 / P95",
    ]
    rows = []
    for slug, template in result["templates"].items():
        latency = template["latency"]
        counts = latency["sweep"]["candidates"]
        forensic = latency["forensic"]
        rows.append(
            [
                slug,
                pair(latency["single_row"]["wall_ms"]),
                pair(latency["single_row"]["worker_ms"]),
                f"{counts['min']} / {counts['median']:g} / {counts['max']}"
                if counts
                else "no risky row had a candidate",
                pair(latency["sweep"]["wall_ms"]),
                pair(latency["sweep"]["worker_ms"]),
                pair(forensic["wall_ms"]) if forensic["status"] == "completed" else forensic["reason"],
            ]
        )
    return (
        f"**Table 2, latency in ms, scored at N=32 anchors with the policy. engine_used: `{engine}`**\n\n"
        + table(headers, rows)
        + "\n\nThe API caps a sweep at 64 candidates (`MAX_CANDIDATES`); the spec's 32 is not the code's ceiling, and the "
        "real count per row depends on each lever constraint. 'End to end' times the API's own call path "
        f"({PATH_OF[result['engine'].get('transport', IN_PROCESS)]}); 'worker-reported' is the worker's own "
        "`gpu_inference_ms`."
    )


def ten_thousand_seconds(result: dict[str, Any]) -> tuple[float | None, float | None]:
    scores, decisions = [], []
    for template in result["templates"].values():
        latency = template["latency"]
        per_row = latency["score_ms_per_row_batched"]
        sweep = latency["sweep"]["worker_ms"]
        swept = per_row + latency["risky_with_candidates_share"] * (sweep["mean"] if sweep else 0.0)
        scores.append(per_row)
        decisions.append(swept)
    return (
        None if not scores else mean(scores) * PER / 1000,
        None if not decisions else mean(decisions) * PER / 1000,
    )


def dollars(seconds: float, hourly: float) -> str:
    return f"${seconds / 3600 * hourly:,.4f}" if hourly > 0 else "price not configured"


def table_three(result: dict[str, Any]) -> str:
    engine = result["engine_used"]
    prices = result["prices"]
    score_s, decision_s = ten_thousand_seconds(result)
    is_gpu = result["engine"]["device"] != "cpu"
    worker_price = (
        (lambda seconds: dollars(seconds, prices["worker_hourly_usd"]))
        if is_gpu
        else (lambda seconds: "not priced: CPU seconds; WORKER_HOURLY_USD prices the GPU worker")
    )
    last = max(budgets_of(result))
    xgb = [cell["xgboost"] for _, n, cell in cells(result) if n == last]
    xgb_s = mean([e["ms_per_row"] for e in xgb]) * PER / 1000
    llm = [cell["csv_llm"] for _, n, cell in cells(result) if n == last]
    rows = [
        [
            f"RowZero, score only (`{engine}`)",
            f"{score_s:,.1f} {'GPU' if is_gpu else 'CPU'}-seconds",
            worker_price(score_s),
            "none",
        ],
        [
            f"RowZero, score + what-if sweep of risky rows (`{engine}`)",
            f"{decision_s:,.1f} {'GPU' if is_gpu else 'CPU'}-seconds",
            worker_price(decision_s),
            "none",
        ],
        [
            "Cold-start XGBoost (API machine CPU, prediction only)",
            f"{xgb_s:,.2f} CPU-seconds",
            dollars(xgb_s, prices["api_hourly_usd"]).replace(
                "price not configured", "price not configured (API_HOURLY_USD)"
            ),
            "none",
        ],
    ]
    if all(done(entry) for entry in llm):
        tokens = mean([e["tokens_per_decision"] for e in llm]) * PER
        usd = [e["cost_per_10k_usd"] for e in llm]
        spent = "price not configured (LLM_*_USD_PER_MTOK)" if None in usd else f"${mean(usd):,.2f}"
        rows.append(
            [f"Naive CSV-in-prompt LLM ({llm[0]['model']})", "n/a (hosted)", spent, f"{tokens:,.0f} tokens"]
        )
    else:
        rows.append(["Naive CSV-in-prompt LLM", NO_KEY, NO_KEY, NO_KEY])
    forensic = [t["latency"]["forensic"] for t in result["templates"].values()]
    briefs = [f for f in forensic if f["status"] == "completed"]
    rows.append(
        [
            "Forensic brief (per brief, not per decision)",
            "n/a (hosted)",
            "see tokens",
            f"{mean([f['tokens_per_brief'] for f in briefs]):,.0f} tokens per brief" if briefs else NO_KEY,
        ]
    )
    return (
        f"**Table 3, cost per {PER:,} decisions, RowZero rows measured with all 32 anchors and the policy, XGBoost at N={last}. engine_used: `{engine}`**\n\n"
        + table(
            ["System", "Measured compute", "Dollars at the configured price", "Token Factory tokens"], rows
        )
        + "\n\nA decision here is one scored holdout row; the sweep line adds the measured what-if sweep for the share of "
        "rows that were risky and had candidates. Spot versus on-demand pricing is not compared: the configuration "
        "has a single `WORKER_HOURLY_USD`, so there is no second price to apply. No price is assumed anywhere."
    )


def tracked(result: dict[str, Any]) -> str:
    engine = result["engine_used"]
    latencies = [t["latency"] for t in result["templates"].values()]
    worst_score = max(item["single_row"]["wall_ms"]["p95"] for item in latencies)
    sweeps = [item["sweep"]["wall_ms"]["p95"] for item in latencies if item["sweep"]["wall_ms"]]
    colds = [item["cold_start"]["fit_ms"] for item in latencies]
    rows = [
        ["P95 single-row score latency, worst template (end to end)", f"{worst_score:.1f} ms"],
        [
            "P95 what-if sweep latency, worst template (end to end)",
            f"{max(sweeps):.1f} ms" if sweeps else "not measured",
        ],
        [
            "Cold-start time, first fit of a context (worker-reported, 32 anchors)",
            f"median {statistics.median(colds):.1f} ms, max {max(colds):.1f} ms over {len(colds)} templates",
        ],
    ]
    return f"**Tracked numbers (decision log section 8, rule 13). engine_used: `{engine}`**\n\n" + table(
        ["Number", "Value"], rows
    )


def reverts_section(results: dict[str, dict[str, Any]]) -> str:
    latest = max(results.values(), key=lambda r: r["created_utc"])
    reverts = latest["git"]["reverts"]
    rows = [
        [phase, str(item["commits"]), str(item["reverts"])] for phase, item in reverts["per_phase"].items()
    ]
    return (
        f"**Reverts per phase** (from the run of `{latest['engine_used']}` at commit `{latest['git']['commit'][:10]}`)\n\n"
        + table(["Phase", "Commits", "Reverts"], rows)
        + f"\n\nHow it was counted: {reverts['method']}"
    )


def mean_f1(result: dict[str, Any], system: str, budget: int) -> float | None:
    entries = [cell[system] for _, n, cell in cells(result) if n == budget]
    return mean([e["macro_f1"] for e in entries]) if entries and all(done(e) for e in entries) else None


def tally(result: dict[str, Any], ours: str) -> tuple[int, int, int, list[str]]:
    ahead, level, behind, xgb_ahead = 0, 0, 0, []
    for slug, budget, cell in cells(result):
        gap = cell[ours]["macro_f1"] - cell["xgboost"]["macro_f1"]
        if gap > TIE:
            ahead += 1
        elif gap < -TIE:
            behind += 1
            xgb_ahead.append(
                f"{slug} at N={budget} ({cell['xgboost']['macro_f1']:.3f} against {cell[ours]['macro_f1']:.3f})"
            )
        else:
            level += 1
    return ahead, level, behind, xgb_ahead


def findings(result: dict[str, Any]) -> list[str]:
    engine = result["engine_used"]
    ours, theirs = "rowzero_policy_overrides", "xgboost"
    out = []
    for budget in budgets_of(result):
        parts = [
            f"{label} {value:.3f}"
            for key, label in SYSTEMS
            if (value := mean_f1(result, key, budget)) is not None
        ]
        out.append(f"N={budget}: mean Macro-F1 over templates, {'; '.join(parts)}.")

    ahead, level, behind, _ = tally(result, "rowzero_policy")
    out.append(
        f"With the same N labelled rows as XGBoost, RowZero (anchors + policy) is ahead of XGBoost on Macro-F1 in "
        f"{ahead} of {ahead + level + behind} template-and-budget cells, within {TIE} (a tie) in {level}, and behind "
        f"in {behind}; mean Macro-F1 by budget, "
        + "; ".join(
            f"N={budget} {mean_f1(result, 'rowzero_policy', budget):.3f} against XGBoost "
            f"{mean_f1(result, theirs, budget):.3f}"
            for budget in budgets_of(result)
        )
        + "."
    )

    ahead, level, behind, xgb_ahead = tally(result, ours)
    total = ahead + level + behind
    out.append(
        f"Of {total} template-and-budget cells, RowZero (policy + overrides) is ahead of XGBoost on Macro-F1 in "
        f"{ahead}, within {TIE} (a tie) in {level}, and behind in {behind}. This column has four more labelled rows "
        f"than XGBoost (N+4 against N), chosen from the model's own validation errors."
    )
    if xgb_ahead:
        out.append("XGBoost is ahead in: " + "; ".join(xgb_ahead) + ".")

    caught: dict[str, list[str]] = {}
    for slug, template in result["templates"].items():
        found = next(
            (
                int(budget)
                for budget in sorted(template["cells"], key=int)
                if template["cells"][budget][theirs]["macro_f1"]
                >= template["cells"][budget][ours]["macro_f1"] - TIE
            ),
            None,
        )
        caught.setdefault("never within the budgets run" if found is None else f"N={found}", []).append(slug)
    out.append(
        f"Anchor budget at which XGBoost reaches RowZero (policy + overrides) within {TIE} Macro-F1: "
        + "; ".join(f"{where}: {', '.join(slugs)}" for where, slugs in sorted(caught.items()))
        + "."
    )

    last = max(budgets_of(result))
    for regime in ("stationary", "zero_day"):
        a = mean([cell[theirs]["regimes"][regime]["macro_f1"] for _, n, cell in cells(result) if n == last])
        b = mean([cell[ours]["regimes"][regime]["macro_f1"] for _, n, cell in cells(result) if n == last])
        out.append(
            f"At N={last}, on the {regime.replace('_', '-')} part of the holdout, mean Macro-F1 is XGBoost {a:.3f} "
            f"and RowZero (policy + overrides) {b:.3f}."
        )

    out.append(doubling_finding(result))
    out.append(policy_finding(result, last))
    out.append(overrides_finding(result))
    out.append(drift_finding(result))
    out.append(dollar_finding(result))
    llm = [cell["csv_llm"] for _, _, cell in cells(result)]
    out.append(
        "Naive CSV-in-prompt LLM: "
        + (
            "; ".join(
                f"N={budget} mean Macro-F1 {mean_f1(result, 'csv_llm', budget):.3f}"
                for budget in budgets_of(result)
            )
            + "."
            if all(done(entry) for entry in llm)
            else next(e["reason"] for e in llm if not done(e))
            + ", so there is no finding about it in this file."
        )
    )
    return [f"[{engine}] {line}" for line in out]


def doubling_finding(result: dict[str, Any]) -> str:
    budgets = budgets_of(result)
    falls = [
        f"{label} {before:.3f} at N={budget} against {after:.3f} at N={2 * budget}"
        for key, label in SYSTEMS
        if key.startswith("rowzero")
        for budget in budgets
        if 2 * budget in budgets
        and (before := mean_f1(result, key, budget)) is not None
        and (after := mean_f1(result, key, 2 * budget)) is not None
        and after < before - TIE
    ]
    return (
        f"Mean Macro-F1 over templates falls by more than {TIE} when the anchor budget doubles for: "
        + "; ".join(falls)
        + "."
        if falls
        else f"No RowZero column's mean Macro-F1 over templates falls by more than {TIE} when the anchor budget doubles."
    )


def policy_finding(result: dict[str, Any], last: int) -> str:
    diffs = [
        cell["rowzero_policy"]["macro_f1"] - cell["rowzero_anchors"]["macro_f1"]
        for _, _, cell in cells(result)
    ]
    better = sum(d > TIE for d in diffs)
    worse = sum(d < -TIE for d in diffs)
    parsed = {
        slug: len(template["cells"][str(last)]["rowzero_policy"]["predicates"])
        for slug, template in result["templates"].items()
    }
    unparsed = sum(
        len(cell["rowzero_policy"]["clauses_not_applied"]) for _, n, cell in cells(result) if n == last
    )
    effect = (
        f"Adding the policy text to anchors changes Macro-F1 by more than {TIE} upward in {better} cells and downward in "
        f"{worse} of {len(diffs)} (mean change {mean(diffs):+.3f})."
    )
    if result["engine"]["reads_policy_text"]:
        how = "This engine is given the policy text as a description for the model."
    else:
        how = (
            "This engine does not read the policy text. The policy reaches it only as 0/1 feature columns that a text "
            f"parser pulls out (numeric thresholds, category names, 'mentions' phrases): at N={last} the parser found "
            + ", ".join(f"{count} for {slug}" for slug, count in parsed.items())
            + f", and the clauses it could not parse and left unapplied number {unparsed} across the templates. Any difference between 'anchors only' and "
            "'anchors + policy' on this tier is therefore the effect of those columns, not of the model reading English; "
            "the free-text columns are not model features on this tier in either variant."
        )
    return effect + " " + how


def overrides_finding(result: dict[str, Any]) -> str:
    diffs = [
        cell["rowzero_policy_overrides"]["macro_f1"] - cell["rowzero_policy"]["macro_f1"]
        for _, _, cell in cells(result)
    ]
    sources = [
        row["source"]
        for _, _, cell in cells(result)
        for row in cell["rowzero_policy_overrides"]["override_rows"]
    ]
    return (
        f"Adding 4 labelled validation rows through the active-learning path ({sources.count('override')} of "
        f"{len(sources)} were corrections of a wrong prediction, the rest confirmations) changes Macro-F1 by more than "
        f"{TIE} upward in {sum(d > TIE for d in diffs)} cells and downward in {sum(d < -TIE for d in diffs)} of "
        f"{len(diffs)} (mean change {mean(diffs):+.3f})."
    )


def drift_finding(result: dict[str, Any]) -> str:
    zero = flagged_zero = normal = flagged_normal = 0
    for _, _, cell in cells(result):
        entry = cell["rowzero_policy"]
        zero += entry["regimes"]["zero_day"]["rows"]
        normal += entry["regimes"]["stationary"]["rows"]
        flagged_zero += entry["ood_flagged"]["zero_day"]
        flagged_normal += entry["ood_flagged"]["stationary"]
    text = (
        f"The drift (OOD) score flagged {flagged_zero} of {zero} zero-day holdout rows and {flagged_normal} of {normal} "
        "stationary rows (RowZero with policy, summed over templates and budgets)."
    )
    if flagged_zero == 0:
        text += " It flagged no zero-day row, so on this data it does not detect the zero-day regime (decision log O-16)."
    return text


def dollar_finding(result: dict[str, Any]) -> str:
    ours, theirs = "rowzero_policy_overrides", "xgboost"
    opposed = []
    for slug, budget, cell in cells(result):
        f1_gap = cell[ours]["macro_f1"] - cell[theirs]["macro_f1"]
        saved_gap = cell[ours]["net_saved_usd"] - cell[theirs]["net_saved_usd"]
        if abs(f1_gap) > TIE and f1_gap * saved_gap <= 0:
            opposed.append(f"{slug} at N={budget}")
    total = sum(1 for _ in cells(result))
    return (
        f"Net dollars saved and Macro-F1 disagree about which of XGBoost and RowZero (policy + overrides) is better in "
        f"{len(opposed)} of {total} cells"
        + (f" ({', '.join(opposed)})" if opposed else "")
        + "; the dollar figure rewards flagging many rows because a false alarm costs only the cheapest lever action "
        "(decision log O-18)."
    )


def tier_section(engine: str, result: dict[str, Any] | None) -> str:
    if result is None:
        return f"## `{engine}`\n\n{NOT_RUN_ENGINE[engine]}\n"
    info = result["engine"]
    versions = ", ".join(f"{name} {version}" for name, version in result["versions"].items())
    git = result["git"]
    header = (
        f"## `{engine}`\n\n"
        f"- engine_used: `{engine}` on `{info['device_name']}`; reads the policy text: {'yes' if info['reads_policy_text'] else 'no'}\n"
        f"- run at {result['created_utc']} UTC, commit `{git['commit'][:10]}`{' (working tree had uncommitted changes)' if git['dirty'] else ''}\n"
        f"- seeds: dataset {result['seeds']['dataset']}, XGBoost {result['seeds']['xgboost']}, engine {result['seeds']['engine']}\n"
        f"- rows: {result['rows']['anchors']} anchors, {result['rows']['validation']} validation and "
        f"{result['rows']['holdout']} holdout per template, budgets {result['budgets']}, "
        f"{len(result['templates'])} templates\n"
        f"- libraries: {versions}\n"
        f"- Token Factory: {result['token_factory']['status']}\n"
    )
    bullets = "\n".join(f"- {line}" for line in findings(result))
    return "\n\n".join(
        [
            header,
            table_one(result),
            table_two(result),
            table_three(result),
            tracked(result),
            "**Key empirical findings (generated from the data above)**\n\n" + bullets,
        ]
    )


def render(results: dict[str, dict[str, Any]]) -> str:
    intro = (
        "# RowZero benchmark results\n\n"
        "Generated by `scripts/run_reproducible_benchmarks.py`; do not edit by hand. Re-render with "
        "`--render-only`. Every number below names the engine tier (`engine_used`) that produced it.\n\n"
        "Setup: six seeded templates, anchor budgets N in 4, 8, 16, 32 (the first N rows of the template's `anchors` "
        "split), scored on the 150-row `holdout` split whose last 35% is the zero-day regime. The four override rows are "
        "taken from the `validation` split, which is disjoint from `holdout`. The same Arena code produces every metric.\n"
    )
    sections = [tier_section(engine, results.get(engine)) for engine in ENGINES]
    reverts = reverts_section(results) if results else ""
    return intro + "\n" + "\n\n".join(sections) + ("\n\n" + reverts if reverts else "") + "\n"
