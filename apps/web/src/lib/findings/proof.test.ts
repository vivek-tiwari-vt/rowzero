import assert from "node:assert/strict";
import { test } from "node:test";
import type { LaneMetrics } from "../api/types.ts";
import type { ArenaLane, ArenaResult } from "../arena.ts";
import { compared, losses, measure, measureFinding, mixUps } from "./proof.ts";

const lane = (id: ArenaLane, over: Partial<LaneMetrics> = {}): LaneMetrics => ({
  lane: id, status: "completed", detail: "", rows: 10, macro_f1: 0.5, ece: null, false_alarms: null, exposure_caught_usd: null,
  exposure_missed_usd: null, net_saved_usd: null, p95_latency_ms: null, cost_per_10k_usd: null, tokens_per_decision: null, confusion: null, ...over,
});
const result = (lanes: LaneMetrics[]): ArenaResult => ({ run_id: "r", anchor_count: 8, test_row_count: 10, lanes });

test("where another does better it is said, a tie is not a loss, a skipped one is not compared", () => {
  const run = result([lane("rowzero_gpu", { p95_latency_ms: 90 }), lane("cold_start_xgboost", { p95_latency_ms: 2 }), lane("csv_prompt_llm", { status: "skipped", macro_f1: 0.9 })]);
  assert.deepEqual(losses(run), ["Time per check, 25 at a time: Tree model 2.0 ms, RowZero 90 ms."]);
  assert.equal(measureFinding(run, measure("score")), "Score out of 100: two are level");
  assert.equal(compared(run), 2);
  assert.equal(measureFinding(result([lane("rowzero_gpu")]), measure("score")), "Score out of 100: not enough to compare");
});

test("mix-ups are shares of what was really there; a problem with no order has no row", () => {
  const grid = mixUps({ labels: ["a", "b"], counts: [[3, 1], [0, 0]] })!;
  assert.deepEqual(grid.rows.map((row) => [row.truth, row.cells.map((cell) => cell.share)]), [["a", [0.75, 0.25]]]);
  assert.equal(mixUps(null), null);
});
