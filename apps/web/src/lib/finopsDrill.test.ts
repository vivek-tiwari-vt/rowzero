import assert from "node:assert/strict";
import { test } from "node:test";
import { drillSteps } from "./finopsDrill.ts";

test("bar widths are proportional to the step milliseconds", () => {
  const { steps, totalMs } = drillSteps({ flush_ms: 10, restore_ms: 30, refit_ms: 60, recovery_ms: 100 });
  assert.deepEqual(steps.map((step) => step.fraction), [0.1, 0.3, 0.6]);
  assert.equal(totalMs, 100);
});

test("a total shorter than a step cannot push a bar past its track", () => {
  const { steps } = drillSteps({ flush_ms: 5, restore_ms: 5, refit_ms: 40, recovery_ms: 20 });
  assert.equal(Math.max(...steps.map((step) => step.fraction)), 1);
});

test("all zero stays zero", () => {
  assert.deepEqual(drillSteps({ flush_ms: 0, restore_ms: 0, refit_ms: 0, recovery_ms: 0 }).steps.map((s) => s.fraction), [0, 0, 0]);
});
