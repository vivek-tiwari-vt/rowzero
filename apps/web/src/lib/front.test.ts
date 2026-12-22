import assert from "node:assert/strict";
import { test } from "node:test";
import type { ArenaRunRecord, Decision } from "./api/types.ts";
import { count, proofFigures, proofFinding, stakePoints, stakeFinding } from "./front.ts";

test("money at stake runs oldest first and skips fine orders", () => {
  const order = (id: string, status: string, usd: number) => ({ id, execution_status: status, value_at_risk_usd: usd, created_at: "2026-12-22T10:11:12.5Z" }) as Decision;
  const points = stakePoints([order("c", "approved", 5), order("b", "no_action", 100), order("a", "awaiting_approval", 7)], (o) => o.id);
  assert.deepEqual(points.map((point) => [point.id, point.total]), [["a", 7], ["b", 7], ["c", 12]]);
  assert.equal(points[0]!.at, "10:11:12");
});

test("the proof takes the newest finished run and names where it is behind", () => {
  const run = (anchors: number, ours: number | null, theirs: number) =>
    ({ anchor_count: anchors, lanes: [{ lane: "rowzero_gpu", macro_f1: ours, p95_latency_ms: 70, ece: 0.2 }, { lane: "cold_start_xgboost", macro_f1: theirs, p95_latency_ms: 1, ece: 0.1 }] }) as unknown as ArenaRunRecord;
  const proof = proofFigures({ shop: [run(4, null, 0.9), run(4, 0.6, 0.1), run(4, 0.1, 0.9), run(8, 0.3, 0.5)], clinic: [] });
  assert.equal(proof.compared, 2);
  assert.deepEqual(proof.behind.map((cell) => cell.anchors), [8]);
  assert.deepEqual(proof.curve.map((row) => [row.anchors, Math.round(row.rowzero)]), [[4, 60], [8, 30]]);
  assert.deepEqual(proof.lessHonest, { worse: 2, of: 2 });
  assert.equal(proofFinding(proof), "RowZero scored higher than XGBoost in 1 of 2 comparisons");
  assert.equal(proofFigures({}).speed, null);
});

test("sentences are right for none and for one", () => {
  assert.equal(count(1, "example"), "1 example");
  assert.equal(count(0, "example"), "0 examples");
  assert.equal(stakeFinding("$0", 0), "No order has come in yet");
  assert.equal(stakeFinding("$5", 1), "$5 was at stake on the latest order");
  assert.equal(stakeFinding("$5", 2), "$5 was at stake on the latest 2 orders");
});
