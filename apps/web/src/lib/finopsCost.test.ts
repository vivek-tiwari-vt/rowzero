import assert from "node:assert/strict";
import { test } from "node:test";
import { costBars, CSV_ROW, gpuCostPer10k, gpuRow, msPerRow, readPrice } from "./finopsCost.ts";

test("prices accept the forms of docs/03 and empty is not zero", () => {
  assert.deepEqual(readPrice("$1.20"), { state: "ok", value: 1.2 });
  assert.deepEqual(readPrice("1.2"), { state: "ok", value: 1.2 });
  assert.deepEqual(readPrice(" 2 "), { state: "ok", value: 2 });
  assert.deepEqual(readPrice("   "), { state: "empty" });
  assert.deepEqual(readPrice("abc"), { state: "invalid" });
  assert.deepEqual(readPrice("-1"), { state: "invalid" });
});

test("measured time per row comes from the batch", () => {
  assert.equal(msPerRow({ gpu_inference_ms: 50, rows_scored: 10 }), 5);
  assert.equal(msPerRow({ gpu_inference_ms: 50, rows_scored: 0 }), null);
  assert.equal(msPerRow(null), null);
});

test("gpu cost of 10,000 rows at 36 ms per row is 360 s of the hourly price", () => {
  assert.ok(Math.abs(gpuCostPer10k(3.6, 36) - 0.36) < 1e-12);
  assert.equal(gpuCostPer10k(0, 36), 0);
});

test("a row with no price or no measured time says which, and is never zero", () => {
  assert.equal(gpuRow("Spot", { state: "empty" }, 5).missing, "Not configured");
  assert.equal(gpuRow("Spot", { state: "ok", value: 2 }, null).missing, "Not measured");
  assert.equal(gpuRow("Spot", { state: "ok", value: 0 }, 36).costUsd, 0);
});

test("the cheaper priced bar is marked and missing rows have no bar", () => {
  const bars = costBars([gpuRow("Spot", { state: "ok", value: 1 }, 36), gpuRow("On-Demand", { state: "ok", value: 3 }, 36), CSV_ROW]);
  assert.deepEqual(bars.map((bar) => bar.token), ["accent-text", "series-none", "series-none"]);
  assert.equal(bars[2].value, null);
  assert.equal(bars[2].text, null);
  assert.equal(bars[2].missing, "Not measured");
  assert.equal(costBars([gpuRow("Spot", { state: "ok", value: 1 }, 36), CSV_ROW])[0].token, "series-none");
});
