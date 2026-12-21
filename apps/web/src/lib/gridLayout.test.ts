import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXED_WIDTH, gridLayout, INSPECTOR_WIDTH, NARROWEST, QUANTILE_WIDTH, RAIL_DOCKS_FROM, RAIL_OPEN_FROM, RAIL_WIDTH, RESCUE_MIN, RESCUE_WIDTH, SIGNALS_MIN } from "./gridLayout.ts";

const cases: Array<[string, number, boolean, ReturnType<typeof gridLayout>]> = [
  ["unmeasured classification", 0, false, { signals: true, quantiles: false, signalsWidth: 0 }],
  ["unmeasured regression", 0, true, { signals: true, quantiles: true, signalsWidth: 0 }],
  ["900 classification", 900, false, { signals: true, quantiles: false, signalsWidth: 196 }],
  ["880 classification", 880, false, { signals: true, quantiles: false, signalsWidth: 176 }],
  ["800 classification, Signals at its minimum", 800, false, { signals: true, quantiles: false, signalsWidth: 96 }],
  ["799 classification, Signals just under it", 799, false, { signals: false, quantiles: false, signalsWidth: 0 }],
  ["880 regression", 880, true, { signals: false, quantiles: true, signalsWidth: 0 }],
  ["1100 regression", 1100, true, { signals: true, quantiles: true, signalsWidth: 284 }],
  ["752 classification", 752, false, { signals: false, quantiles: false, signalsWidth: 0 }],
  ["752 regression", 752, true, { signals: false, quantiles: true, signalsWidth: 0 }],
  ["727 regression, P50 / P90 gone", 727, true, { signals: false, quantiles: false, signalsWidth: 0 }],
  ["592 classification", 592, false, { signals: false, quantiles: false, signalsWidth: 0 }],
  ["592 regression", 592, true, { signals: false, quantiles: false, signalsWidth: 0 }],
];

for (const [name, width, hasQuantiles, expected] of cases) {
  test(`gridLayout: ${name}`, () => {
    assert.deepEqual(gridLayout(width, hasQuantiles), expected);
  });
}

test("gridLayout: the fixed widths add up", () => {
  assert.equal(FIXED_WIDTH, 680);
  assert.equal(NARROWEST, FIXED_WIDTH - RESCUE_WIDTH + RESCUE_MIN);
});

test("gridLayout: shown tracks fit and Signals keeps its minimum", () => {
  for (const hasQuantiles of [false, true]) {
    for (let width = 400; width <= 2000; width++) {
      const { signals, quantiles, signalsWidth } = gridLayout(width, hasQuantiles);
      if (signals) assert.ok(signalsWidth >= SIGNALS_MIN - 24, `signalsWidth at ${width}`);
      if (quantiles) assert.ok(hasQuantiles, `quantiles only on a regression workspace, at ${width}`);
      if (signals && hasQuantiles) assert.ok(quantiles, `P50 / P90 is never dropped before Signals, at ${width}`);
      if (width < NARROWEST) continue;
      const minimum = signals ? FIXED_WIDTH + (quantiles ? QUANTILE_WIDTH : 0) : NARROWEST + (quantiles ? QUANTILE_WIDTH : 0);
      assert.ok(minimum <= width, `tracks at ${width}`);
    }
  }
});

test("the rail docks only where the grid keeps its narrowest width, and is open by default only where it docks", () => {
  assert.equal(RAIL_DOCKS_FROM, 1306);
  assert.ok(RAIL_DOCKS_FROM - RAIL_WIDTH - INSPECTOR_WIDTH - 2 >= NARROWEST);
  assert.ok(RAIL_DOCKS_FROM - 1 - RAIL_WIDTH - INSPECTOR_WIDTH - 2 < NARROWEST);
  assert.ok(RAIL_OPEN_FROM >= RAIL_DOCKS_FROM);
});
