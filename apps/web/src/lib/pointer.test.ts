import assert from "node:assert/strict";
import { test } from "node:test";
import { beside, curveAt, keyStep, type Side } from "./pointer.ts";

let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test("loop: a dot goes through every point, stays between neighbours, and is gone in a gap", () => {
  for (let run = 0; run < 300; run += 1) {
    const step = 1 + random() * 40;
    const points = Array.from({ length: Math.floor(random() * 40) }, (_, index) => (random() < 0.15 ? null : { x: 50 + index * step, y: random() * 200 }));
    const curve = curveAt(points);
    points.forEach((point, index) => {
      const next = points[index + 1];
      if (point) assert.ok(Math.abs((curve(point.x) as number) - point.y) < 1e-6);
      if (point && next) {
        const y = curve(point.x + step * random()) as number;
        assert.ok(y >= Math.min(point.y, next.y) - 1e-6 && y <= Math.max(point.y, next.y) + 1e-6);
      }
      if (point === null || next === null) assert.equal(curve(50 + (index + 0.5) * step), null);
    });
  }
  assert.equal(curveAt([])(5), null);
  assert.equal(curveAt([{ x: 5, y: 9 }])(5), 9);
  assert.equal(curveAt([{ x: 0, y: 0 }, { x: 10, y: 20 }])(5), 10);
  assert.equal(curveAt([{ x: 0, y: 7 }, { x: 5, y: 7 }, { x: 10, y: 7 }])(3), 7);
});

test("loop: a tooltip up to 45% of the chart wide never leaves it and stays 6 px clear of the line", () => {
  for (const room of [160, 326, 560, 1200]) {
    for (let size = 20; size <= room * 0.45; size += 9) {
      let was: Side = "after";
      for (let run = 0; run < 400; run += 1) {
        const at = random() * room;
        const { side, start } = beside(at, size, room, 16, was);
        was = side;
        assert.ok(start >= 0 && start + size <= room);
        assert.ok(at <= start - 6 + 1e-9 || at >= start + size + 6 - 1e-9, `${at} in ${start} to ${start + size} of ${room}`);
      }
    }
  }
});

test("a tooltip keeps its side while it fits, and a wide one does not swap at all", () => {
  assert.equal(beside(400, 180, 700, 16, "after").side, "after");
  assert.equal(beside(400, 180, 700, 16, "before").side, "before");
  assert.equal(beside(600, 180, 700, 16, "after").side, "before");
  assert.equal(beside(100, 180, 700, 16, "before").side, "after");
  for (const at of [160, 163, 166]) for (const was of ["before", "after"] as const) assert.equal(beside(at, 250, 326, 12, was).side, was);
  assert.equal(beside(10, 400, 326, 12, "after").start, 0);
});

test("keys", () => {
  assert.deepEqual(["ArrowLeft", "ArrowRight", "Home", "End"].map((key) => keyStep(key, null, 5)), [4, 0, 0, 4]);
  assert.equal(keyStep("ArrowRight", 4, 5), 4);
  assert.equal(keyStep("ArrowLeft", 0, 5), 0);
  assert.equal(keyStep("PageDown", 3, 5), null);
  assert.equal(keyStep("ArrowDown", 3, 10), null);
  assert.equal(keyStep("ArrowDown", 3, 10, { down: 4 }), 7);
  assert.equal(keyStep("ArrowDown", 7, 10, { down: 4 }), 7);
  assert.equal(keyStep("Enter", 1, 5), null);
  assert.equal(keyStep("End", null, 0), null);
});

test("a pointer trembling anywhere swaps the tooltip's side at most once", () => {
  for (const room of [160, 326, 560, 1200]) {
    for (const size of [room * 0.45, room * 0.45 - 16, room * 0.3]) {
      for (let at = 2; at < room - 2; at += 1) {
        let was: Side = "after";
        let swaps = 0;
        for (let turn = 0; turn < 20; turn += 1) {
          const { side } = beside(at + (turn % 2 ? 2 : -2), size, room, 16, was);
          if (side !== was) swaps += 1;
          was = side;
        }
        assert.ok(swaps <= 1, `${swaps} swaps at ${at}, ${size} in ${room}`);
      }
    }
  }
});
