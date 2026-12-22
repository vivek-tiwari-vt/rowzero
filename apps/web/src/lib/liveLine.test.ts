import assert from "node:assert/strict";
import { test } from "node:test";
import { between, countAt, framed, liveLayout, livePoints, place, SHOWN, startFrom, TOP, totalAt, type LivePoint } from "./liveLine.ts";
import { linePath, segments } from "./paths.ts";
import { BOTTOM } from "./trendLayout.ts";

const HEIGHT = 220;
const WIDTHS = [326, 534, 1084];

const run = (steps: readonly number[]): LivePoint[] => {
  let total = 0;
  return steps.map((step, index) => ({ id: `${index}`, label: `Order ${index + 1}`, at: "14:05:12", total: (total += step) }));
};
/** Repeatable: about two in five put something at stake, up to `most`. */
const some = (seed: number, count: number, most = 500) => {
  let state = seed;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  return run(Array.from({ length: count }, () => (next() < 0.6 ? 0 : Math.round(next() * most * 100) / 100)));
};
/** The height of the drawn curve at `x`. */
const curveAt = (drawn: ReturnType<typeof segments>, x: number) => {
  const [a, b, c, d] = drawn.find(([from, , , to]) => x >= from.x - 1e-9 && x <= to.x + 1e-9)!;
  const t = (x - a.x) / (d.x - a.x);
  return (1 - t) ** 3 * a.y + 3 * (1 - t) ** 2 * t * b.y + 3 * (1 - t) * t * t * c.y + t ** 3 * d.y;
};
const rest = (points: readonly LivePoint[], width: number) => {
  const layout = liveLayout(points, points.length, "usd", width);
  return { layout, at: place(layout, layout.target, HEIGHT) };
};

test("the dot is on the line at every moment of a glide, also while the axis changes", () => {
  for (let seed = 1; seed < 60; seed += 1) {
    for (const width of WIDTHS) {
      const points = some(seed, 5 + seed * 3, 10 ** (1 + (seed % 5)));
      const was = liveLayout(points, points.length - 1, "usd", width);
      const now = liveLayout(points, points.length, "usd", width);
      for (let share = 0; share <= 1; share += 0.05) {
        const frame = between(was.target, now.target, share);
        const at = place(now, frame, HEIGHT);
        const drawn = segments(livePoints(points, frame, at));
        assert.ok(Math.abs(curveAt(drawn, now.right) - at.y(totalAt(points, frame.edge))) < 1e-6);
        assert.ok(drawn[0][0].x <= now.left && drawn[drawn.length - 1][3].x >= now.right, "the line fills the window");
      }
    }
  }
});

test("the past is never redrawn: a new point moves every older one by one step and nothing else", () => {
  const points = some(7, 90);
  const layout = liveLayout(points, 80, "usd", 534);
  const next = { ...layout.target, edge: 81 };
  const before = livePoints(points.slice(0, 80), layout.target, place(layout, layout.target, HEIGHT));
  const later = livePoints(points.slice(0, 81), next, place(layout, next, HEIGHT));
  for (let i = 1; i < before.length - 1; i += 1) {
    assert.ok(Math.abs(later[i - 1].x - (before[i].x - layout.step)) < 1e-9);
    assert.ok(Math.abs(later[i - 1].y - before[i].y) < 1e-9);
  }
});

test("a line that is held still does not change when points arrive", () => {
  const points = some(7, 90);
  const layout = liveLayout(points.slice(0, 80), 80, "usd", 534);
  const at = place(layout, layout.target, HEIGHT);
  for (let more = 81; more <= 90; more += 1) assert.deepEqual(livePoints(points.slice(0, more), layout.target, at), livePoints(points.slice(0, 80), layout.target, at));
});

test("at rest every point is inside the plot and the dot is at the exact total", () => {
  for (let seed = 1; seed < 200; seed += 1) {
    const points = some(seed, 1 + (seed % 90), 10 ** (seed % 7));
    const { layout, at } = rest(points, 534);
    assert.equal(totalAt(points, points.length), points[points.length - 1].total);
    for (const point of livePoints(points, layout.target, at).slice(1, -1)) assert.ok(point.y >= TOP - 1e-6 && point.y <= HEIGHT - BOTTOM + 1e-6);
  }
});

test("none, one, equal, all fine, falling and huge totals all give a line and an axis", () => {
  for (const steps of [[], [0], [120], [0, 0, 0], [5, 0, 0], [100, -40, 20], [1e12, 1e12]]) {
    for (const width of WIDTHS) {
      const points = run(steps);
      const { layout, at } = rest(points, width);
      assert.doesNotMatch(linePath(livePoints(points, layout.target, at)), /NaN|Infinity/);
      assert.ok(layout.target.high > layout.target.low && layout.step > 0);
      assert.equal(new Set(layout.ticks.map((tick) => tick.text)).size, layout.ticks.length);
    }
  }
  assert.deepEqual(rest(run([0, 0]), 326).layout.ticks.map((tick) => tick.text), ["$0", "$1"]);
});

test("through a burst the dot stays inside the plot, on every frame", () => {
  const steps = [0, 268, 0, 0, 91.5, 0, 412, 0, 0, 0, 1284, 0, 37, 0, 0, 560];
  const all = run(Array.from({ length: 80 }, (_, index) => steps[index % steps.length]));
  for (let from = 1; from <= 60; from += 1) {
    for (const burst of [5, 15]) {
      const points = all.slice(0, from + burst);
      const was = liveLayout(points, from, "usd", 326);
      const now = liveLayout(points, from + burst, "usd", 326);
      const start = startFrom(was.target, now.target);
      for (let share = 0; share <= 1; share += 0.02) {
        const frame = framed(points, between(start, now.target, share));
        const y = place(now, frame, HEIGHT).y(totalAt(points, frame.edge));
        assert.ok(y >= TOP - 1e-6 && y <= HEIGHT - BOTTOM + 1e-6, `${from} + ${burst} at ${share}: ${y}`);
      }
    }
  }
});

test("the plot does not move sideways while the total has five digits or fewer", () => {
  const lefts = [[], [1], [150], [4000], [9000], [11000], [60000]].map((steps) => liveLayout(run(steps), steps.length, "usd", 534).left);
  assert.equal(new Set(lefts).size, 1);
});

test("a glide starts where the line is, never more than three points back, and a reset is a cut", () => {
  const to = { edge: 200, low: 0, high: 1 };
  assert.equal(startFrom({ ...to, edge: 199.4 }, to).edge, 199.4);
  assert.equal(startFrom({ ...to, edge: 12 }, to).edge, 197);
  assert.deepEqual(startFrom({ edge: 201, low: 0, high: 9 }, to), to);
  assert.deepEqual(startFrom(null, to), to);
});

test("the times between are whole, 12 px apart and at most four; pointing finds the nearest point", () => {
  for (const width of WIDTHS) {
    for (const most of [100, 100000]) {
      for (let count = 1; count <= 200; count += 1) {
        const points = some(3, count, most);
        const { layout, at } = rest(points, width);
        const centres = layout.times.filter((time) => at.isWhole(time.count)).map((time) => at.x(time.count));
        // Between the two at the ends; the narrowest plot may have none.
        assert.ok(centres.length <= 4);
        assert.ok(centres.every((x) => x - (8 * 7) / 2 >= layout.left + 16 - 1e-9), "no time starts in the fade");
        centres.slice(1).forEach((x, index) => assert.ok(x - centres[index] >= 8 * 7 + 12 - 1e-9));
        const first = Math.max(1, count - SHOWN + 1);
        for (let one = first; one <= count; one += 7) assert.equal(countAt(at.x(one) + layout.step * 0.4, layout, count, count), one);
        assert.equal(countAt(-50, layout, count, count), first);
        assert.equal(countAt(5000, layout, count, count), count);
      }
    }
  }
});

test("the first and the newest on screen are timed at any count and width, and no two times overlap", () => {
  const wide = 8 * 7;
  for (const width of WIDTHS) {
    for (let count = 1; count <= 130; count += 1) {
      const points = some(count, count, 100);
      const layout = liveLayout(points, count, "usd", width);
      const at = place(layout, layout.target, HEIGHT);
      assert.equal(layout.last, points[count - 1].at);
      assert.equal(layout.first?.at, count > 1 ? points[Math.max(1, count - SHOWN + 1) - 1].at : undefined);
      const inner = layout.times.filter((time) => at.isWhole(time.count)).map((time) => at.x(time.count) - wide / 2);
      const starts = [...(layout.first ? [layout.first.x] : []), ...inner, layout.right - wide];
      assert.ok(starts[0] >= layout.left || count === 1, `${count} at ${width}`);
      starts.slice(1).forEach((x, i) => assert.ok(x - starts[i] >= wide + 12 - 1e-6, `${count} at ${width}: ${starts.join(", ")}`));
    }
  }
});
