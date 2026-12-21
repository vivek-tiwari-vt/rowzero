import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXED_WIDTH, gridLayout, QUANTILE_WIDTH, RESCUE_MIN, SIGNALS_MIN } from "./gridLayout.ts";

const cases: Array<[string, number, boolean, ReturnType<typeof gridLayout>]> = [
  ["unmeasured classification", 0, false, { signals: true, quantiles: false, signalsWidth: 0 }],
  ["unmeasured regression", 0, true, { signals: true, quantiles: true, signalsWidth: 0 }],
  ["880 classification", 880, false, { signals: true, quantiles: false, signalsWidth: 232 }],
  ["880 regression", 880, true, { signals: true, quantiles: true, signalsWidth: 120 }],
  ["752 classification", 752, false, { signals: true, quantiles: false, signalsWidth: 104 }],
  ["752 regression", 752, true, { signals: false, quantiles: true, signalsWidth: 0 }],
  ["592 classification", 592, false, { signals: false, quantiles: false, signalsWidth: 0 }],
  ["592 regression", 592, true, { signals: false, quantiles: false, signalsWidth: 0 }],
];

for (const [name, width, hasQuantiles, expected] of cases) {
  test(`gridLayout: ${name}`, () => {
    assert.deepEqual(gridLayout(width, hasQuantiles), expected);
  });
}

test("gridLayout: shown tracks fit and Signals keeps its minimum", () => {
  for (const hasQuantiles of [false, true]) {
    for (let width = 400; width <= 2000; width++) {
      const { signals, quantiles, signalsWidth } = gridLayout(width, hasQuantiles);
      if (signals) assert.ok(signalsWidth >= SIGNALS_MIN - 24, `signalsWidth at ${width}`);
      if (width < 576) continue;
      const minimum = signals
        ? FIXED_WIDTH + (quantiles ? QUANTILE_WIDTH : 0)
        : FIXED_WIDTH - 168 + RESCUE_MIN + (quantiles ? QUANTILE_WIDTH : 0);
      assert.ok(minimum <= width, `tracks at ${width}`);
    }
  }
});
