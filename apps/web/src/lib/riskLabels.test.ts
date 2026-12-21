import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFIDENCE_EDGES, OOD_BIN_COUNT } from "./chartData.ts";
import { confidenceColLabels, oodRowLabels } from "./riskLabels.ts";

test("the compact risk map labels are the lower edge of every bin, one per row and column", () => {
  assert.deepEqual(oodRowLabels(), ["0.8", "0.6", "0.4", "0.2", "0"]);
  assert.deepEqual(confidenceColLabels(), ["<50", "50", "60", "70", "80", "90"]);
  assert.equal(oodRowLabels().length, OOD_BIN_COUNT);
  assert.equal(confidenceColLabels().length, CONFIDENCE_EDGES.length - 1);
});

test("loop: labels read in order, highest OOD first and lowest confidence first", () => {
  const rows = oodRowLabels().map(Number);
  const cols = confidenceColLabels().map((text) => Number(text.replace("<", "")));
  for (let at = 1; at < rows.length; at += 1) assert.ok(rows[at] < rows[at - 1]);
  for (let at = 1; at < cols.length; at += 1) assert.ok(cols[at] >= cols[at - 1]);
});
