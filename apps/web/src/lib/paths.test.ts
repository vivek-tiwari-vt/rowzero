import assert from "node:assert/strict";
import { test } from "node:test";
import { bandPath, linePath, ringArcs, runs, stack } from "./paths.ts";

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test("a null breaks a line instead of dropping to zero", () => {
  const points = [{ x: 0, y: 1 }, null, { x: 2, y: 3 }, { x: 3, y: 4 }];
  assert.deepEqual(runs(points).map((run) => run.length), [1, 2]);
  assert.equal(linePath(points), "M0.0 1.0M2.0 3.0L3.0 4.0");
  assert.equal(bandPath(points, points), "M0.0 1.0L0.0 1.0ZM2.0 3.0L3.0 4.0L3.0 4.0L2.0 3.0Z");
  assert.equal(linePath([]), "");
});

test("loop: stacks add up, gap together, and never go below zero", () => {
  for (let run = 0; run < 300; run += 1) {
    const length = Math.floor(random() * 200);
    const series = Array.from({ length: 1 + Math.floor(random() * 4) }, () => Array.from({ length }, () => (random() < 0.1 ? null : random() * 100 - 10)));
    const layers = stack(series, length);
    for (let index = 0; index < length; index += 1) {
      const missing = series.some((values) => values[index] === null);
      let floor = 0;
      for (const [which, layer] of layers.entries()) {
        const pair = layer[index];
        assert.equal(pair === null, missing);
        if (!pair) continue;
        assert.equal(pair[0], floor);
        assert.equal(pair[1], floor + Math.max(0, series[which][index] as number));
        floor = pair[1];
      }
    }
  }
});

test("loop: ring arcs stay on the circle and do not overlap", () => {
  for (let run = 0; run < 500; run += 1) {
    const values = Array.from({ length: Math.floor(random() * 4) }, () => (random() < 0.2 ? null : random() < 0.2 ? 0 : random() * 1000));
    if (run % 2 && values.length) values[0] = 100000;
    const arcs = ringArcs(values, 300, 10, 2);
    // Each round end reaches 5 px past its arc; the ends of neighbours, the last and first too, stay 2 px apart.
    arcs.forEach((arc, at) => {
      assert.ok(Number.isFinite(arc.length) && arc.length > 0 && (values[arc.index] ?? 0) > 0);
      if (arcs.length < 2) return;
      const next = arcs[(at + 1) % arcs.length];
      const free = next.start + (at + 1 === arcs.length ? 300 : 0) - (arc.start + arc.length);
      assert.ok(free - 10 >= 2 - 1e-6, `${values}: ${free}`);
    });
  }
});
