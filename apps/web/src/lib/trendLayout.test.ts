import assert from "node:assert/strict";
import { test } from "node:test";
import type { Format, Series } from "./charts.ts";
import { BOTTOM, TOP, trendLayout } from "./trendLayout.ts";

let seed = 5;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test("loop: every coordinate is finite and inside the box", () => {
  const lengths = [0, 1, 2, 200];
  for (let run = 0; run < 600; run += 1) {
    const length = lengths[run % 4];
    const size = [0, 0.4, 100, 1e6][Math.floor(random() * 4)];
    const values = () => Array.from({ length }, () => (run % 7 === 0 || random() < 0.1 ? null : (random() * 2 - (run % 2)) * size));
    const series: Series[] = Array.from({ length: 1 + (run % 5) }, (_, i) => ({ id: `${i}`, label: `Series ${i}`, color: "series-1", values: values() }));
    const kind = (["line", "area", "stack"] as const)[run % 3];
    const format: Format = run % 2 ? "count" : "usd";
    const width = 200 + random() * 1000;
    const out = trendLayout({ kind, format, series, labels: Array.from({ length }, (_, i) => `${i}`), range: run % 5 ? undefined : { label: "Usual", low: values(), high: values() } }, width, 220);
    assert.ok(out.ticks.length >= 2 && Number.isFinite(out.left) && out.left < out.right, `run ${run}`);
    const points = [...out.lines, ...out.floors, ...(out.band ? [out.band.low, out.band.high] : [])].flat();
    for (const point of points) {
      if (!point) continue;
      assert.ok(point.x >= out.left - 1e-6 && point.x <= out.right + 1e-6, `run ${run} x ${point.x}`);
      assert.ok(point.y >= TOP - 1e-6 && point.y <= 220 - BOTTOM + 1e-6, `run ${run} y ${point.y}`);
    }
  }
});

test("an area stands on zero, not on the lowest tick", () => {
  const series: Series[] = [{ id: "a", label: "A", color: "series-1", values: [-40, 70] }];
  const { floors, y } = trendLayout({ kind: "area", format: "usd", labels: ["1", "2"], series }, 500, 220);
  assert.deepEqual(floors[0].map((point) => point?.y), [y(0), y(0)]);
});

test("the reference label sits where no line runs", () => {
  const series: Series[] = [{ id: "a", label: "A", color: "series-1", values: [55, 55, 55, 0, 100] }];
  const { referenceAt, y, left } = trendLayout({ kind: "line", format: "usd", labels: ["1", "2", "3", "4", "5"], series, reference: { value: 50, label: "Target" } }, 500, 220);
  assert.ok(referenceAt);
  // The series runs along the reference on the left, so "left, above" is taken: the label goes elsewhere.
  assert.ok(!(referenceAt.x === left + 4 && referenceAt.y === y(50) - 6));
});

test("scores are whole numbers on the axis", () => {
  const series: Series[] = [{ id: "a", label: "A", color: "series-1", values: [88, 89] }];
  const { ticks } = trendLayout({ kind: "line", format: "score", labels: ["1", "2"], series }, 500, 220);
  assert.equal(new Set(ticks.map((tick) => tick.text)).size, ticks.length);
  assert.ok(ticks.every((tick) => Number.isInteger(tick.value)));
});
