import assert from "node:assert/strict";
import { test } from "node:test";
import type { Observability, Part } from "../api/types.ts";
import { kindsOf, WRONG_KINDS } from "./kinds.ts";
import { aiRows, BANDS, costText, slowRuns, slowSteps, speedBins, speedGrid, uptimeRows } from "./shape.ts";

let seed = 3;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

test("histogram and grid hold the same orders, and a missing cell is zero", () => {
  for (let run = 0; run < 100; run++) {
    const buckets = Array.from({ length: 1 + random(48) }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 21, 0, i * 30)).toISOString() })) as Observability["buckets"];
    const speed = buckets.flatMap((bucket) => BANDS.flatMap((band) => (random(3) ? [] : [{ at: bucket.at, from_ms: band.from, to_ms: null, orders: 1 + random(9) }])));
    const total = speed.reduce((sum, cell) => sum + cell.orders, 0);
    const grid = speedGrid({ buckets, speed, hours: 24 });
    assert.equal(speedBins(speed).reduce((sum, bin) => sum + bin.value, 0), total);
    assert.equal(grid.rows.flatMap((row) => row.cells).reduce((sum, cell) => sum + cell.value!, 0), total);
    assert.equal(grid.rows[0].cells.length, grid.columns.length);
  }
});

test("a step that holds others is not ranked beside them", () => {
  const steps = ["check_order", "ask_model", "model_compute", "save"].map((name, i) => ({ name, part: "api", runs: 1, errors: 0, p50_ms: 1, p95_ms: 100 - i, max_ms: 100 })) as Observability["steps"];
  assert.deepEqual(slowSteps(steps).map((step) => step.label), ["The model works it out", "Save"]);
});

test("an unpriced model never reads as free", () => {
  const use = (cost_usd: number | null) => ({ model: "m", role: "fast", calls: 1, errors: 0, prompt_tokens: 100, completion_tokens: 100, cost_usd });
  assert.equal(aiRows([use(1), use(null)])[0].cost, null);
  assert.equal(aiRows([use(1), use(2)])[0].cost, 3);
  assert.equal(aiRows([use(1)])[0].words, 150);
  assert.equal(costText(null), "no price set");
  assert.equal(costText(0.0004), "$0.0004");
  assert.equal(costText(0.00002), "under $0.0001");
});

test("a part never checked in an hour is unknown, not down", () => {
  const rows = uptimeRows([{ part: "model", state: "not_connected", detail: "", latency_ms: null, since: null, uptime: [{ at: "2026-12-21T00:00:00Z", samples: 0, running: 0, latency_ms: null }] }] as Part[]);
  assert.equal(rows[0].bars[0].share, null);
});

test("the failure filter leaves good news out of what went wrong", () => {
  assert.deepEqual(kindsOf("all"), []);
  assert.ok(kindsOf("problems").includes("part_up"));
  assert.ok(!WRONG_KINDS.includes("part_up"));
  assert.ok(kindsOf("apps").includes("delivery_failed"));
});

test("a run is named by its order, never by a raw id", () => {
  const runs = [{ trace_id: "t", name: "check_order", started_at: "2026-12-21T10:05:00Z", duration_ms: 9, errors: 1, external_row_id: "row-12", workspace_slug: "fintech_checkout" }] as Observability["slowest"];
  assert.match(slowRuns(runs, 168)[0].label, /^Order 12 at 21 Dec,? 10:05$/);
  assert.deepEqual(slowRuns(runs, 24), [{ id: "t", label: "Order 12 at 10:05", value: 9, note: "It had an error" }]);
});

test("the day's share of passed checks weighs every check alike", () => {
  const hour = (samples: number, running: number) => ({ at: "2026-12-21T00:00:00Z", samples, running, latency_ms: null });
  const [row] = uptimeRows([{ part: "model", state: "running", detail: "", latency_ms: null, since: null, uptime: [hour(1, 0), hour(60, 60)] }] as Part[]);
  assert.equal(row.passed, 60 / 61);
});
