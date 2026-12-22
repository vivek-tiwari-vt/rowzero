import assert from "node:assert/strict";
import { test } from "node:test";
import { fitLabels, linear, nearestIndex, niceScale, placeTip, squareRoot } from "./scale.ts";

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

test("loop: a tooltip that fits the box stays inside it", () => {
  for (let run = 0; run < 500; run += 1) {
    const box = { width: 200 + random() * 400, height: 100 + random() * 300 };
    const tip = { width: random() * 200, height: random() * 100 };
    const { left, top } = placeTip({ x: random() * box.width, y: random() * box.height }, tip, box);
    assert.ok(left >= 0 && top >= 0 && left + tip.width <= box.width + 1e-9 && top + tip.height <= box.height + 1e-9);
  }
});

test("loop: labels step equally, sit 12 px apart, keep the first and never leave the plot", () => {
  for (let run = 0; run < 2000; run += 1) {
    const count = 1 + Math.floor(random() * 200);
    const to = 200 + random() * 900;
    const left = random() * 60;
    const step = count > 1 ? (to - 8 - left) / (count - 1) : 0;
    const centers = Array.from({ length: count }, (_, index) => left + index * step);
    const widths = centers.map(() => Math.min(to, 8 + random() * (run % 3 ? 70 : 292)));
    const kept = fitLabels(centers, widths, 0, to);
    assert.equal(kept[0].index, 0);
    assert.ok(kept.length <= 6);
    assert.ok(new Set(kept.slice(1).map((label, i) => label.index - kept[i].index)).size <= 1);
    kept.forEach(({ index, at }, i) => {
      assert.ok(at - widths[index] / 2 >= -1e-9 && at + widths[index] / 2 <= to + 1e-9);
      if (i) assert.ok(at - widths[index] / 2 >= kept[i - 1].at + widths[kept[i - 1].index] / 2 + 12 - 1e-9);
      // Every label after the first stands on its mark, so what is seen is evenly spaced too.
      if (i) assert.ok(Math.abs(at - centers[index]) <= 4);
    });
  }
});

test("the nearest point to a pointer", () => {
  assert.equal(nearestIndex(-20, 10, 90, 5), 0);
  assert.equal(nearestIndex(47, 10, 90, 5), 2);
  assert.equal(nearestIndex(500, 10, 90, 5), 4);
  assert.equal(nearestIndex(30, 10, 90, 1), 0);
});

test("a wide second label sends on to the next step instead of leaving a hole", () => {
  const labels = ["Card", "Bank transfer from an account opened today", "Cash", "Other"];
  const centers = labels.map((_, index) => 22 + (index + 0.5) * ((326 - 22) / 4));
  assert.deepEqual(fitLabels(centers, labels.map((label) => label.length * 7), 0, 326).map((label) => label.index), [0, 2]);
});
