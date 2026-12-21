import assert from "node:assert/strict";
import { test } from "node:test";
import { KPI_BLOCK, overviewContentWidth, overviewLayout, RIBBON_MAX_COLUMNS, RIBBON_MIN_COLUMNS, RIBBON_NAME_COLUMN, RIBBON_NAMES_FROM, rowsScope, TILE_MIN } from "./overviewLayout.ts";

const shown = (width: number) => {
  const layout = overviewLayout(width);
  return [layout.ribbon, layout.valueAtRisk, layout.ribbonNames];
};

test("overviewLayout: unmeasured shows everything", () => {
  assert.deepEqual(overviewLayout(0), { ribbon: true, valueAtRisk: true, chartInner: 0, ribbonNames: false, ribbonColumns: 24, longScope: false, legendCount: false });
});

test("overviewLayout: the centre widths of docs/03 2.3", () => {
  // 1440 px, rail closed, inspector docked: a 1040 px centre, 1008 px of band. All tiles, the ribbon with dots only.
  assert.deepEqual(shown(1008), [true, true, false]);
  assert.equal(overviewLayout(1008).chartInner, 222);
  // 1680 px, rail open: a 992 px centre, 960 px of band.
  assert.deepEqual(shown(960), [true, true, false]);
  // 1920 px, rail open: 1232 px of band; the ribbon names its classes.
  assert.deepEqual(shown(1232), [true, true, true]);
  // 1280 px, inspector docked: 848 px of band. The ribbon goes first.
  assert.deepEqual(shown(848), [false, true, false]);
  // 900 px, both sheets overlay: 868 px of band. 3 tiles of 201 px fit.
  assert.deepEqual(shown(868), [true, true, false]);
  // 1440 px, rail docked as well: a 752 px centre, 720 px of band. Risk map and value at risk.
  assert.deepEqual(shown(720), [false, true, false]);
  // Narrower than two tiles: the risk map alone.
  assert.deepEqual(shown(KPI_BLOCK + 2 * TILE_MIN + 15), [false, false, false]);
});

test("overviewLayout: loop over widths, ribbon first and then value at risk give way, every shown tile has TILE_MIN", () => {
  let previous = overviewLayout(1);
  for (let width = 1; width <= 2400; width += 1) {
    const layout = overviewLayout(width);
    assert.ok(!layout.ribbon || layout.valueAtRisk, `ribbon implies value at risk at ${width}`);
    const charts = 1 + Number(layout.valueAtRisk) + Number(layout.ribbon);
    if (charts > 1) assert.ok(Math.floor((width - KPI_BLOCK - 8 * charts) / charts) >= TILE_MIN, `tile room at ${width}`);
    assert.ok(layout.ribbonColumns >= RIBBON_MIN_COLUMNS && layout.ribbonColumns <= RIBBON_MAX_COLUMNS, `columns at ${width}`);
    if (layout.ribbonNames) {
      assert.ok(layout.ribbon, `names only with the ribbon at ${width}`);
      assert.ok(Math.floor((width - KPI_BLOCK - 24) / 3) >= RIBBON_NAMES_FROM, `names room at ${width}`);
    }
    if (layout.ribbon && layout.ribbonColumns > RIBBON_MIN_COLUMNS && layout.ribbonColumns < RIBBON_MAX_COLUMNS) {
      const labels = layout.ribbonNames ? RIBBON_NAME_COLUMN : 8;
      assert.ok(layout.ribbonColumns * 4 + labels + 8 <= layout.chartInner, `columns fit at ${width}`);
    }
    if (width > 1) assert.ok(Number(layout.ribbon) >= Number(previous.ribbon) && Number(layout.valueAtRisk) >= Number(previous.valueAtRisk), `tiles only appear as the band widens, at ${width}`);
    previous = layout;
  }
});

test("overviewContentWidth: a band too narrow for one chart tile becomes a strip with all four tiles", () => {
  assert.equal(overviewContentWidth(0), 0);
  const fits = KPI_BLOCK + 8 + TILE_MIN;
  assert.equal(overviewContentWidth(fits), fits);
  assert.equal(overviewContentWidth(1008), 1008);
  const strip = overviewContentWidth(fits - 1);
  assert.equal(overviewContentWidth(343), strip);
  assert.deepEqual(shown(strip), [true, true, true]);
  assert.equal(Math.floor((strip - KPI_BLOCK - 24) / 3), RIBBON_NAMES_FROM);
});

test("rowsScope says what the figure was computed over", () => {
  assert.equal(rowsScope(48, true), "last 48 rows");
  assert.equal(rowsScope(30, false), "30 rows");
});
