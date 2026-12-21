import assert from "node:assert/strict";
import { test } from "node:test";
import { gpuCostPer10k, msPerRow, readPrice } from "./finopsCost.ts";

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
