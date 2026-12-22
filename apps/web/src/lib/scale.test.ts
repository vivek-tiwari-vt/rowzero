import assert from "node:assert/strict";
import { test } from "node:test";
import { fitLabels, linear, nearestIndex, niceScale, placeTip, squareRoot, thinLabels } from "./scale.ts";

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test("loop: ticks cover the data, are evenly spaced and number at most 6", () => {
  for (let run = 0; run < 2000; run += 1) {
    const size = 10 ** (random() * 6 - 2);
    const values = Array.from({ length: Math.floor(random() * 6) }, () => (random() < 0.15 ? null : (random() * 2 - (run % 2)) * size));
    const { domain, ticks } = niceScale(values, { zero: run % 3 === 0 });
    const said = `${values} -> ${ticks}`;
    assert.ok(ticks.length >= 3 && ticks.length <= 6, said);
    for (const value of values) if (value !== null) assert.ok(value >= domain[0] - size * 1e-9 && value <= domain[1] + size * 1e-9, said);
    const step = ticks[1] - ticks[0];
    ticks.forEach((tick, index) => index && assert.ok(Math.abs(tick - ticks[index - 1] - step) < step * 1e-6, said));
  }
});

test("flat, empty and whole-number axes", () => {
  for (const values of [[], [0, 0], [5], [-5], [null]]) assert.ok(niceScale(values).domain[1] > niceScale(values).domain[0]);
  for (const values of [[1], [0.2, 0.4], [-0.3], [2.5]]) {
    const { ticks } = niceScale(values, { whole: true });
    assert.ok(ticks.length > 1 && ticks.every(Number.isInteger), `${values}`);
  }
});

test("linear and square-root scales", () => {
  assert.equal(linear([0, 10], [0, 100])(5), 50);
  assert.equal(linear([3, 3], [0, 100])(3), 50);
  assert.equal(squareRoot([0, 100], [0, 10])(25), 5);
  assert.equal(squareRoot([-4, 4], [-2, 2])(-4), -2);
});

test("loop: kept labels never touch and the first is kept", () => {
  for (let run = 0; run < 500; run += 1) {
    const count = 1 + Math.floor(random() * 200);
    const step = 1 + random() * 40;
    const centers = Array.from({ length: count }, (_, index) => index * step);
    const widths = centers.map(() => 8 + random() * 60);
    const kept = thinLabels(centers, widths);
    assert.equal(kept[0], 0);
    if (centers[count - 1] - widths[count - 1] / 2 >= centers[0] + widths[0] / 2 + 8) assert.equal(kept.at(-1), count - 1);
    kept.forEach((at, index) => {
      if (index) assert.ok(centers[at] - widths[at] / 2 >= centers[kept[index - 1]] + widths[kept[index - 1]] / 2 + 8);
    });
  }
});

test("loop: a tooltip that fits the box stays inside it", () => {
  for (let run = 0; run < 500; run += 1) {
    const box = { width: 200 + random() * 400, height: 100 + random() * 300 };
    const tip = { width: random() * 200, height: random() * 100 };
    const { left, top } = placeTip({ x: random() * box.width, y: random() * box.height }, tip, box);
    assert.ok(left >= 0 && top >= 0 && left + tip.width <= box.width + 1e-9 && top + tip.height <= box.height + 1e-9);
  }
});

test("loop: kept labels are every n-th one, and stay inside their chart", () => {
  for (let run = 0; run < 500; run += 1) {
    const count = 2 + Math.floor(random() * 200);
    const to = 200 + random() * 600;
    const centers = Array.from({ length: count }, (_, index) => ((index + 0.5) * to) / count);
    const widths = centers.map(() => 8 + random() * 80);
    const gaps = thinLabels(centers, widths).map((at, i, kept) => at - kept[i - 1]).slice(1, -1);
    assert.ok(new Set(gaps).size <= 1, `${gaps}`);
    for (const { index, at } of fitLabels(centers, widths, 0, to)) assert.ok(at - widths[index] / 2 >= -1e-9 && at + widths[index] / 2 <= to + 1e-9);
  }
});

test("the nearest point to a pointer", () => {
  assert.equal(nearestIndex(-20, 10, 90, 5), 0);
  assert.equal(nearestIndex(47, 10, 90, 5), 2);
  assert.equal(nearestIndex(500, 10, 90, 5), 4);
  assert.equal(nearestIndex(30, 10, 90, 1), 0);
});
