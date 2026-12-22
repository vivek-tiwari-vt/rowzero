import assert from "node:assert/strict";
import { test } from "node:test";
import type { Anchor, Decision, Lever, RescueAction } from "./api/types.ts";
import {
  anchorBalance,
  classRibbon,
  columnQualityBars,
  confusionShares,
  drillSegments,
  exposureSegments,
  forecastRange,
  kpiSeries,
  labelSides,
  laneBars,
  latencyHistogram,
  leverGrid,
  probabilityBars,
  riskMap,
  valueAtRiskSeries,
} from "./chartData.ts";

const action = (changes: RescueAction["changes"], delta: number, overrides: Partial<RescueAction> = {}): RescueAction => ({
  changes,
  delta_ev_usd: delta,
  delta_p_safe: 0.1,
  direct_cost_usd: 1,
  friction_rate: 0,
  p_safe_after: 0.9,
  total_cost_usd: 1,
  ...overrides,
});

let serial = 0;
const decision = (overrides: Partial<Decision> = {}): Decision => {
  serial += 1;
  return {
    acted_at: null,
    alternative_actions: [],
    class_probabilities: { ok: 0.5, fraud: 0.5 },
    created_at: "2026-12-21T10:00:00Z",
    decided_by: null,
    engine_used: "kumo-tabular-small-cpu",
    evidence_image: null,
    executed_action: null,
    execution_status: "no_action",
    external_row_id: `row-${serial}`,
    forensic_report: null,
    gpu_latency_ms: 10,
    ground_truth_label: null,
    id: `id-${serial}`,
    is_ood: false,
    masked_payload: {},
    ood_score: 0.1,
    p_safe: 0.8,
    predicted_class: "ok",
    priced_fixes: [],
    quantile_forecast: null,
    recommended_action: null,
    trace_id: null,
    value_at_risk_usd: 0,
    workspace_slug: "w",
    ...overrides,
  };
};

/** Deterministic pseudo-random numbers in [0, 1). */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const cell = <R>(grid: { cols: number; cells: R[] }, row: number, col: number): R => grid.cells[row * grid.cols + col];

test("risk map: hand-computed cells, newest id, domain and true-scale reference lines", () => {
  const newest = decision({ class_probabilities: { a: 0.55, b: 0.45 }, ood_score: 0.9, value_at_risk_usd: 100 });
  const older = decision({ class_probabilities: { a: 0.55, b: 0.45 }, ood_score: 0.85, value_at_risk_usd: 50 });
  const calm = decision({ class_probabilities: { a: 0.95, b: 0.05 }, ood_score: 0.1, value_at_risk_usd: 10 });
  const { grid, domain, referenceLines, skipped } = riskMap([newest, older, calm], 0.78, calm.id);
  assert.equal(skipped, 0);
  assert.deepEqual([...domain], [0, 150]);
  const hot = cell(grid, 0, 1);
  assert.equal(hot.ref.rows, 2);
  assert.equal(hot.ref.valueAtRisk, 150);
  assert.equal(hot.ref.newestId, newest.id);
  assert.equal(hot.token, "heat-7");
  assert.equal(hot.ink, "ramp-ink-high");
  assert.equal(hot.text, "2");
  assert.equal(hot.ring, false);
  const low = cell(grid, 4, 5);
  assert.equal(low.ref.rows, 1);
  assert.equal(low.token, "heat-1");
  assert.equal(low.ring, true);
  const empty = cell(grid, 2, 2);
  assert.equal(empty.token, "heat-0");
  assert.equal(empty.text, null);
  assert.equal(empty.ref.newestId, null);
  assert.deepEqual(grid.rowLabels, ["0.8–1.0", "0.6–0.8", "0.4–0.6", "0.2–0.4", "0.0–0.2"]);
  assert.equal(grid.colLabels[0], "0.0–0.5");
  assert.equal(referenceLines[0].label, "Watch 0.55");
  assert.ok(Math.abs(referenceLines[0].at - 2.25) < 1e-9);
  assert.ok(Math.abs(referenceLines[1].at - 1.1) < 1e-9);
});

test("risk map: edges fall in the upper bin, the top of both scales is inside the grid", () => {
  const edge = decision({ class_probabilities: { a: 0.6 }, ood_score: 0.6, value_at_risk_usd: 1 });
  const top = decision({ class_probabilities: { a: 1 }, ood_score: 1, value_at_risk_usd: 1 });
  const { grid } = riskMap([edge, top], 0.78);
  assert.equal(cell(grid, 1, 2).ref.rows, 1);
  assert.equal(cell(grid, 0, 5).ref.rows, 1);
});

test("risk map: an empty list is an all-empty grid, a row without probabilities is skipped, not drawn as zero", () => {
  const empty = riskMap([], 0.78);
  assert.ok(empty.grid.cells.every((c) => c.token === "heat-0" && c.ref.rows === 0));
  const noProbabilities = riskMap([decision({ class_probabilities: {}, value_at_risk_usd: 99 })], 0.78);
  assert.equal(noProbabilities.skipped, 1);
  assert.ok(noProbabilities.grid.cells.every((c) => c.ref.rows === 0));
});

test("risk map property: cell sums equal the input totals", () => {
  const next = rng(7);
  for (let round = 0; round < 40; round += 1) {
    const rows = Array.from({ length: Math.floor(next() * 80) }, () => {
      const top = 0.3 + next() * 0.7;
      return decision({ class_probabilities: { a: top, b: 1 - top }, ood_score: next(), value_at_risk_usd: Math.floor(next() * 5000) });
    });
    const { grid } = riskMap(rows, 0.78);
    const count = grid.cells.reduce((sum, c) => sum + c.ref.rows, 0);
    const money = grid.cells.reduce((sum, c) => sum + c.ref.valueAtRisk, 0);
    assert.equal(count, rows.length);
    assert.ok(Math.abs(money - rows.reduce((sum, row) => sum + row.value_at_risk_usd, 0)) < 1e-6);
    for (const c of grid.cells) assert.ok(c.ref.rows === 0 ? c.ref.newestId === null : rows.some((row) => row.id === c.ref.newestId));
  }
});

test("class ribbon: oldest to newest, one column per decision, classes in policy order", () => {
  const first = decision({ class_probabilities: { ok: 0.9, fraud: 0.1 } });
  const second = decision({ class_probabilities: { ok: 0.2, fraud: 0.8 } });
  const third = decision({ class_probabilities: { ok: 0.5 } });
  const { grid, columnIds, classTokens } = classRibbon([third, second, first], ["ok", "fraud"], ["ok"], 2);
  assert.deepEqual(columnIds, [second.id, third.id]);
  assert.deepEqual(grid.rowLabels, ["ok", "fraud"]);
  assert.deepEqual(classTokens, ["series-none", "series-1"]);
  assert.equal(grid.cols, 2);
  assert.equal(cell(grid, 1, 0).token, "cool-6");
  assert.equal(cell(grid, 1, 1).token, "cool-0");
  assert.equal(cell(grid, 1, 1).tip.rows[0].value, "not measured");
  assert.equal(cell(grid, 0, 0).ref.decisionId, second.id);
});

test("class ribbon property: every column carries its decision's own probabilities, and at most n columns", () => {
  const next = rng(11);
  for (let round = 0; round < 30; round += 1) {
    const rows = Array.from({ length: Math.floor(next() * 70) }, () => {
      const p = next();
      return decision({ class_probabilities: { ok: p, fraud: 1 - p } });
    });
    const n = 1 + Math.floor(next() * 60);
    const { grid, columnIds } = classRibbon(rows, ["ok", "fraud"], ["ok"], n);
    assert.equal(grid.cols, Math.min(n, rows.length));
    columnIds.forEach((id, col) => {
      const source = rows.find((row) => row.id === id);
      assert.ok(source);
      assert.equal(cell(grid, 0, col).ref.decisionId, id);
      assert.equal(cell(grid, 0, col).tip.rows[0].value, `${(source.class_probabilities.ok * 100).toFixed(1)}%`);
    });
  }
});

test("KPI series: running totals over the window, oldest to newest", () => {
  const rows = [
    decision({ execution_status: "approved", executed_action: action({ a: 1 }, 40) }),
    decision({ execution_status: "awaiting_approval" }),
    decision({ execution_status: "auto_executed", executed_action: action({ a: 1 }, 25) }),
    decision({ execution_status: "no_action" }),
  ];
  const series = kpiSeries(rows.slice().reverse());
  assert.deepEqual(series.rowsScored.map((p) => p.value), [1, 2, 3, 4]);
  assert.deepEqual(series.atRisk.map((p) => p.value), [1, 2, 3, 3]);
  assert.deepEqual(series.executed.map((p) => p.value), [1, 1, 2, 2]);
  assert.deepEqual(series.netSaved.map((p) => p.value), [40, 40, 65, 65]);
  assert.deepEqual(series.rowsScored.map((p) => p.id), rows.map((row) => row.id));
  assert.equal(kpiSeries(rows.slice().reverse(), 2).rowsScored.length, 2);
  assert.deepEqual(kpiSeries([]).netSaved, []);
});

test("value at risk series: a marker only on rows with a rescue, coloured by state", () => {
  const rows = [
    decision({ value_at_risk_usd: 300, execution_status: "awaiting_approval", recommended_action: action({ a: 1 }, 10) }),
    decision({ value_at_risk_usd: 20 }),
    decision({ value_at_risk_usd: 90, execution_status: "approved", recommended_action: action({ a: 1 }, 10) }),
    decision({ value_at_risk_usd: 70, execution_status: "no_viable_action", recommended_action: action({ a: 1 }, -3) }),
  ];
  const points = valueAtRiskSeries(rows.slice().reverse());
  assert.deepEqual(points.map((p) => p.valueAtRisk), [300, 20, 90, 70]);
  assert.deepEqual(points.map((p) => p.marker), ["status-warn", null, "status-safe", "status-critical"]);
  assert.deepEqual(points.map((p) => p.index), [0, 1, 2, 3]);
  assert.equal(points[0].stateLabel, "Needs review");
});

const anchor = (label: string, enabled = true): Anchor => ({ assigned_label: label, created_at: "", id: label + Math.random(), is_enabled: enabled, operator_rationale: null, row_payload: {}, source: "seed" });

test("anchor balance: enabled anchors per class in policy order, unobserved classes named", () => {
  const { segments, total, unobserved } = anchorBalance([anchor("ok"), anchor("ok"), anchor("fraud"), anchor("fraud", false), anchor("stray")], ["ok", "fraud", "chargeback"], ["ok"]);
  assert.deepEqual(segments.map((s) => [s.key, s.value, s.token]), [["ok", 2, "series-none"], ["fraud", 1, "series-1"], ["chargeback", 0, "series-2"], ["stray", 1, "series-none"]]);
  assert.equal(total, 4);
  assert.deepEqual(unobserved, ["chargeback"]);
});

const lever = (column: string, values: (string | number)[]): Lever => ({ column, options: values.map((value) => ({ value, constraint_expr: "", direct_cost_usd: 0, friction_rate: 0 })) });
const placedCells = (grid: ReturnType<typeof leverGrid>) => grid.panels.flatMap((panel) => panel.grid.cells.filter((c) => c.ref !== null));

test("lever grid, two levers: columns are lever one, rows lever two, the unchanged cell has no action", () => {
  const sweep = [action({ a: 2 }, 30), action({ b: "y" }, -10), action({ a: 2, b: "y" }, 60)];
  const grid = leverGrid(sweep, [lever("a", [1, 2]), lever("b", ["x", "y"])], { a: 1, b: "x" }, sweep[2]);
  assert.equal(grid.panels.length, 1);
  const { grid: g } = grid.panels[0];
  assert.deepEqual(g.colLabels, ["1", "2"]);
  assert.deepEqual(g.rowLabels, ["x", "y"]);
  assert.equal(cell(g, 0, 0).ref, null);
  assert.equal(cell(g, 0, 0).tip.title, "Current setting");
  assert.equal(cell(g, 0, 1).ref?.delta_ev_usd, 30);
  assert.equal(cell(g, 1, 0).ref?.delta_ev_usd, -10);
  assert.equal(cell(g, 1, 1).ref?.delta_ev_usd, 60);
  assert.equal(cell(g, 1, 1).ring, true);
  assert.equal(cell(g, 0, 1).ring, false);
  assert.equal(cell(g, 1, 1).token, "div-pos-3");
  assert.equal(cell(g, 1, 0).token, "div-neg-1");
  assert.equal(cell(g, 1, 1).text, "+$60");
  assert.equal(grid.maxAbs, 60);
  assert.deepEqual(grid.unplaced, []);
});

test("lever grid, one lever: one row; a current value outside the options is added as the unchanged column", () => {
  const sweep = [action({ a: 1 }, 5), action({ a: 2 }, 9)];
  const grid = leverGrid(sweep, [lever("a", [1, 2])], { a: 7 }, null);
  const { grid: g } = grid.panels[0];
  assert.equal(g.rows, 1);
  assert.deepEqual(g.colLabels, ["7", "1", "2"]);
  assert.deepEqual(g.rowLabels, [""]);
  assert.equal(cell(g, 0, 0).ref, null);
  assert.equal(cell(g, 0, 2).ref?.delta_ev_usd, 9);
});

test("lever grid, a null current value is the unchanged setting named none", () => {
  const sweep = [action({ a: 1 }, 5)];
  const { panels } = leverGrid(sweep, [lever("a", [1, 2])], { a: null }, null);
  assert.deepEqual(panels[0].grid.colLabels, ["none", "1", "2"]);
});

test("lever grid, three levers: small multiples keyed by the third, an entry on a fourth lever is unplaced, no levers is empty", () => {
  const sweep = [action({ a: 2, c: 20 }, 4), action({ c: 20 }, 3), action({ d: 1 }, 1)];
  const grid = leverGrid(sweep, [lever("a", [1, 2]), lever("b", ["x"]), lever("c", [10, 20])], { a: 1, b: "x", c: 10 }, null);
  assert.deepEqual(grid.panels.map((p) => p.label), ["c 10", "c 20"]);
  assert.equal(cell(grid.panels[1].grid, 0, 1).ref?.delta_ev_usd, 4);
  assert.equal(cell(grid.panels[1].grid, 0, 0).ref?.delta_ev_usd, 3);
  assert.equal(grid.unplaced.length, 1);
  assert.deepEqual(leverGrid(sweep, [], {}, null).panels, []);
});

test("lever grid property: exactly one cell per sweep entry for any subset of the candidates", () => {
  const levers = [lever("a", [1, 2, 3]), lever("b", ["x", "y"]), lever("c", [10, 20, 30])];
  const current = { a: 1, b: "x", c: 10 };
  const singles = levers.flatMap((l) => l.options.filter((o) => o.value !== current[l.column as keyof typeof current]).map((o) => [l.column, o.value] as const));
  const candidates: RescueAction["changes"][] = singles.map(([column, value]) => ({ [column]: value }));
  for (let i = 0; i < singles.length; i += 1) {
    for (let j = i + 1; j < singles.length; j += 1) {
      if (singles[i][0] !== singles[j][0]) candidates.push({ [singles[i][0]]: singles[i][1], [singles[j][0]]: singles[j][1] });
    }
  }
  const next = rng(3);
  for (let round = 0; round < 60; round += 1) {
    const sweep = candidates.filter(() => next() < 0.6).map((changes) => action(changes, Math.round((next() - 0.4) * 500)));
    for (const count of [1, 2, 3]) {
      const grid = leverGrid(sweep, levers.slice(0, count), current, sweep[0] ?? null);
      const used = sweep.filter((entry) => Object.keys(entry.changes).every((key) => levers.slice(0, count).some((l) => l.column === key)));
      assert.equal(placedCells(grid).length, used.length);
      assert.equal(grid.unplaced.length, sweep.length - used.length);
      for (const entry of used) assert.equal(placedCells(grid).filter((c) => c.ref === entry).length, 1);
    }
  }
});

test("confusion matrix: counts, share of the true class, trailing other column without a row", () => {
  const grid = confusionShares({ labels: ["ok", "fraud", "other"], counts: [[8, 1, 1], [0, 0, 0]] });
  assert.ok(grid);
  assert.equal(grid.rows, 2);
  assert.equal(grid.cols, 3);
  assert.deepEqual(grid.rowLabels, ["ok", "fraud"]);
  assert.deepEqual(grid.colLabels, ["ok", "fraud", "other"]);
  assert.equal(cell(grid, 0, 0).text, "8");
  assert.equal(cell(grid, 0, 0).ref.share, 0.8);
  assert.equal(cell(grid, 0, 0).token, "cool-6");
  assert.equal(cell(grid, 0, 1).token, "cool-1");
  assert.equal(cell(grid, 1, 1).ref.share, null);
  assert.equal(cell(grid, 1, 1).token, "cool-0");
  assert.equal(confusionShares(null), null);
  assert.equal(confusionShares({ labels: [], counts: [] }), null);
});

test("latency histogram: hand-computed bins, nearest-rank P50 and P95", () => {
  const rows = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((gpu_latency_ms) => decision({ gpu_latency_ms }));
  const h = latencyHistogram(rows, 3);
  assert.deepEqual(h.bins.map((b) => b.count), [3, 3, 4]);
  assert.equal(h.p50, 5);
  assert.equal(h.p95, 10);
  assert.deepEqual(h.domain && [...h.domain], [1, 10]);
});

test("latency histogram: no rows, and all-equal rows", () => {
  const none = latencyHistogram([]);
  assert.equal(none.n, 0);
  assert.equal(none.p50, null);
  assert.equal(none.p95, null);
  const same = latencyHistogram([decision({ gpu_latency_ms: 4 }), decision({ gpu_latency_ms: 4 })]);
  assert.deepEqual(same.bins.map((b) => b.count), [2]);
  assert.equal(same.p95, 4);
});

test("latency histogram property: counts equal the row count, percentiles are measured values", () => {
  const next = rng(5);
  for (let round = 0; round < 40; round += 1) {
    const rows = Array.from({ length: 1 + Math.floor(next() * 150) }, () => decision({ gpu_latency_ms: Math.round(next() * 400) / 4 }));
    const h = latencyHistogram(rows, 1 + Math.floor(next() * 30));
    assert.equal(h.bins.reduce((sum, b) => sum + b.count, 0), rows.length);
    assert.ok(rows.some((row) => row.gpu_latency_ms === h.p50));
    assert.ok(rows.some((row) => row.gpu_latency_ms === h.p95));
    assert.ok((h.p50 ?? 0) <= (h.p95 ?? 0));
  }
});

test("drill segments carry the three measured steps and the API total", () => {
  const { segments, totalMs } = drillSegments({ flush_ms: 120, restore_ms: 80.5, refit_ms: 900, recovery_ms: 1200 });
  assert.deepEqual(segments.map((s) => [s.key, s.value, s.token, s.text]), [["flush", 120, "cool-3", "120 ms"], ["restore", 80.5, "cool-5", "81 ms"], ["refit", 900, "cool-7", "900 ms"]]);
  assert.equal(totalMs, 1200);
});

test("forecast range: lowest and highest quantile, p50 as the median, null under two quantiles", () => {
  assert.deepEqual(forecastRange({ p90: 30, p10: 10, p50: 18 }), { low: { key: "p10", value: 10 }, high: { key: "p90", value: 30 }, median: { key: "p50", value: 18 } });
  assert.equal(forecastRange({ p10: 1, p90: 2 })?.median, null);
  assert.equal(forecastRange({ p50: 1 }), null);
  assert.equal(forecastRange(null), null);
});

test("bar rows: nulls stay null; lanes keep their tokens; column quality never divides by zero", () => {
  const lanes = [{ id: "rowzero_gpu", name: "RowZero" }, { id: "csv_prompt_llm", name: "CSV" }] as const;
  const bars = laneBars(lanes, { rowzero_gpu: 12, csv_prompt_llm: null, cold_start_xgboost: 3 }, (v) => `${v} ms`);
  assert.deepEqual(bars.map((b) => [b.value, b.text, b.token]), [[12, "12 ms", "lane-rowzero"], [null, null, "lane-llm"]]);
  assert.equal(laneBars(lanes, null, String, "not configured")[0].missing, "not configured");
  assert.equal(laneBars(lanes, null, String)[0].value, null);
  const quality = columnQualityBars({ null_rate: 0.25, cardinality: 40 }, 200);
  assert.deepEqual(quality.map((b) => b.value), [0.25, 0.2]);
  assert.equal(columnQualityBars({ null_rate: 0, cardinality: 5 }, 0)[1].value, null);
  assert.equal(columnQualityBars({ null_rate: 0, cardinality: 500 }, 200)[1].value, 1);
});

test("exposure and probability bars", () => {
  const exposure = exposureSegments({ exposure_caught_usd: 1200, exposure_missed_usd: null });
  assert.deepEqual(exposure.map((s) => [s.value, s.token, s.text]), [[1200, "status-safe", "$1,200"], [null, "status-critical", null]]);
  const bars = probabilityBars({ class_probabilities: { fraud: 0.7, ok: 0.3, extra: 0.01 } }, ["ok", "fraud"], ["ok"]);
  assert.deepEqual(bars.map((b) => [b.key, b.token, b.text]), [["ok", "series-none", "30.0%"], ["fraud", "series-1", "70.0%"], ["extra", "series-none", "1.0%"]]);
});

test("label sides: toward the room, flipped near an edge or when a neighbouring line is in the way", () => {
  assert.deepEqual(labelSides([20, 280], [60, 60], 300), ["right", "left"]);
  assert.deepEqual(labelSides([270], [60], 300), ["left"]);
  assert.deepEqual(labelSides([120], [60], 300), ["right"]);
  // P50 at 140 and P95 at 170: each label would cross the other line on its preferred side.
  assert.deepEqual(labelSides([140, 170], [60, 60], 300), ["left", "right"]);
  // Nowhere fits: keep the side with more room.
  assert.deepEqual(labelSides([30], [400], 300), ["right"]);
});

test("label sides: loop, a lone line keeps the side with more room", () => {
  for (let x = 0; x <= 300; x += 1) assert.equal(labelSides([x], [60], 300)[0], x < 150 ? "right" : "left");
});
