import assert from "node:assert/strict";
import { test } from "node:test";
import { bandAround, bandPath, layerEdge, linePath, ringArcs, runs, segments, slopes, stack, stackSlopes, type Point, stepPath, thickRoof } from "./paths.ts";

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

/** Heights along a cubic. */
const along = ([a, b, c, d]: Point[]) => Array.from({ length: 51 }, (_, i) => i / 50).map((t) => (1 - t) ** 3 * a.y + 3 * (1 - t) ** 2 * t * b.y + 3 * (1 - t) * t * t * c.y + t ** 3 * d.y);

test("loop: a curve passes through every point and never leaves the range of the two neighbours", () => {
  for (let run = 0; run < 1000; run += 1) {
    let x = 0;
    const points = Array.from({ length: 1 + Math.floor(random() * 12) }, () => ({ x: (x += 1 + random() * 40), y: random() < 0.2 ? 50 : random() * 100 }));
    const parts = segments(points);
    assert.equal(parts.length, points.length - 1);
    assert.ok(slopes(points).every(Number.isFinite));
    parts.forEach((part, i) => {
      assert.deepEqual([part[0], part[3]], [points[i], points[i + 1]]);
      const [low, high] = [Math.min(points[i].y, points[i + 1].y), Math.max(points[i].y, points[i + 1].y)];
      for (const y of along(part)) assert.ok(y >= low - 1e-9 && y <= high + 1e-9, `${y} outside ${low} to ${high}`);
    });
  }
});

test("equal values stay flat, one point has no line, and a band walks the same curve back", () => {
  const flat = [0, 1, 2, 3].map((x) => ({ x, y: 7 }));
  assert.ok(segments(flat).every((part) => part.every((point) => point.y === 7)));
  assert.equal(linePath([{ x: 1, y: 2 }]), "M1.0 2.0");
  const bent = [{ x: 0, y: 0 }, { x: 30, y: 30 }, { x: 60, y: 0 }];
  const [there, back] = bandPath(bent, bent).split("L");
  const numbers = (d: string) => d.match(/-?[\d.]+/g)!;
  const pairs = (list: string[]) => Array.from({ length: list.length / 2 }, (_, i) => `${list[2 * i]} ${list[2 * i + 1]}`);
  assert.deepEqual(pairs(numbers(back)).reverse(), pairs(numbers(there)));
});

test("loop: between two points no stacked layer is thinner than nothing", () => {
  for (let run = 0; run < 300; run += 1) {
    const length = 2 + Math.floor(random() * 10);
    const values = Array.from({ length: 1 + Math.floor(random() * 4) }, () => Array.from({ length }, () => (random() < 0.3 ? 0 : random() * 50)));
    const layers = stack(values, length);
    const lines = layers.map((layer) => layer.map((pair, i) => pair && { x: i * 10, y: 300 - pair[1] }));
    const { floors, roofs } = stackSlopes(lines, 300);
    roofs.forEach((roof, which) => {
      const [top, bottom] = [segments(roof as Point[]), segments(floors[which] as Point[])];
      top.forEach((part, i) => {
        const under = along(bottom[i]);
        along(part).forEach((y, t) => assert.ok(y <= under[t] + 1e-9, `${values}`));
      });
    });
  }
});

test("loop: a stack never rises above the curve of its own totals", () => {
  for (let run = 0; run < 2000; run += 1) {
    const length = 2 + Math.floor(random() * 10);
    const values = Array.from({ length: 1 + Math.floor(random() * 4) }, () => Array.from({ length }, () => (random() < 0.3 ? 0 : random() * 20)));
    const layers = stack(values, length);
    const { roofs } = stackSlopes(layers.map((layer) => layer.map((pair, i) => pair && { x: i * 10, y: 300 - pair[1] })), 300);
    const top = roofs[roofs.length - 1] as Point[];
    segments(top).forEach((part, i) => {
      const [low, high] = [Math.min(top[i].y, top[i + 1].y), Math.max(top[i].y, top[i + 1].y)];
      for (const y of along(part)) assert.ok(y >= low - 1e-9 && y <= high + 1e-9, `${JSON.stringify(values)}: ${y} outside ${low} to ${high}`);
    });
  }
});

test("a layer worth nothing has no edge over the layer below", () => {
  const stacked = (values: number[][]) => stackSlopes(stack(values, values[0].length).map((layer) => layer.map((pair, i) => pair && { x: i * 10, y: 100 - pair[1] })), 100);
  const empty = stacked([[5, 8, 6, 9], [0, 0, 0, 0]]);
  assert.equal(layerEdge(empty.roofs[1], empty.floors[1]), "");
  // Drawn from where it starts to where it ends, one step to each side.
  const some = stacked([[5, 5, 5, 5, 5], [0, 0, 4, 0, 0]]);
  const edge = layerEdge(some.roofs[1], some.floors[1]);
  assert.equal(edge.split("M").length - 1, 2);
  assert.ok(edge.startsWith("M10.0 ") && edge.endsWith("30.0 95.0"), edge);
});

test("loop: a line that is inside its band at every point stays inside between them", () => {
  for (let run = 0; run < 2000; run += 1) {
    const length = 2 + Math.floor(random() * 8);
    const line = Array.from({ length }, (_, i) => (random() < 0.1 ? null : { x: i * 60, y: 100 + random() * 100 }));
    const off = (sign: number) => line.map((point, i) => (point ? { x: point.x, y: point.y + sign * (random() < 0.3 ? 0 : random() * 20) } : { x: i * 60, y: 150 }));
    const band = bandAround(line, off(1), off(-1));
    for (let i = 0; i + 1 < length; i += 1) {
      if (!line[i] || !line[i + 1]) continue;
      // The segments of whole paths: a slope depends on the neighbours.
      const part = (points: readonly (Point | null)[]) => {
        const whole = runs(points).find((r) => r.some((p) => p.x === i * 60)) as Point[];
        return along(segments(whole)[whole.findIndex((p) => p.x === i * 60)]);
      };
      const [mid, low, high] = [part(line), part(band.low), part(band.high)];
      mid.forEach((y, t) => assert.ok(y <= low[t] + 1e-9 && y >= high[t] - 1e-9, `run ${run} segment ${i}`));
    }
  }
});

test("a step outline is one closed shape over every column", () => {
  assert.equal(stepPath([5, 2], 10, 3, 20), "M10 20V5H13V2H16V20");
});

test("a gliding stacked edge covers no more of a layer worth nothing than its resting edge", () => {
  const thickness = [3, 2, 0, 0, 0, 0, 0, 0, 1, 2];
  const floor = thickness.map((_, i) => ({ x: i * 50, y: 100 }));
  const roof = thickness.map((worth, i) => ({ x: i * 50, y: 100 - worth * 10 }));
  const kept = thickRoof(roof, floor);
  assert.deepEqual(kept.map((point) => point !== null), [true, true, true, false, false, false, false, true, true, true]);
  // The stretches a glide draws are the ones at rest, so nothing flashes over the layer below.
  const starts = (path: string) => path.split("M").length - 1;
  assert.equal(starts(linePath(kept)), 2);
  assert.ok(kept.every((point, i) => point === null || point === roof[i]));
  assert.ok(thickRoof(floor, floor).every((point) => point === null));
});
