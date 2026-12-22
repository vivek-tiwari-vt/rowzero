import assert from "node:assert/strict";
import { test } from "node:test";
import { between, heightAt, outline, trace } from "./morph.ts";
import { thickRoof, type Point } from "./paths.ts";

let seed = 5;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const line = (): (Point | null)[] => {
  const count = Math.floor(random() * 30);
  const flat = random() < 0.2 ? random() * 200 : null;
  return Array.from({ length: count }, (_, index) => (random() < 0.15 ? null : { x: 40 + (index * 300) / count, y: flat ?? random() * 200 }));
};

test("loop: a change starts on the old line, ends on the new one and stays between the two", () => {
  for (let run = 0; run < 500; run += 1) {
    const [old, next] = [trace(line()), trace(line())];
    const step = between(old, next);
    if (old.flat().length < 2 || next.flat().length < 2) {
      assert.equal(step, null);
      continue;
    }
    for (const t of [0, 0.4, 1]) {
      const now = step!(t);
      assert.deepEqual(now.map((part) => part.length), next.map((part) => part.length));
      now.forEach((part, which) =>
        part.forEach(({ x, y }, index) => {
          const [was, to] = [heightAt(old.flat(), x), next[which][index].y];
          assert.ok(Number.isFinite(y) && y >= Math.min(was, to) - 1e-9 && y <= Math.max(was, to) + 1e-9);
          if (t === 0) assert.ok(Math.abs(y - was) < 1e-9);
          if (t === 1) assert.ok(Math.abs(y - to) < 1e-9);
        }),
      );
    }
  }
});

test("loop: a traced line passes through every measured point without piling up points", () => {
  for (let run = 0; run < 500; run += 1) {
    const points = line();
    const all = trace(points).flat();
    for (const point of points) if (point) assert.ok(all.some((other) => Math.abs(other.x - point.x) < 1e-9 && Math.abs(other.y - point.y) < 1e-9));
    assert.ok(all.length <= 300 / 2 + 2 * points.length + 1);
  }
});

test("an area's outline closes once per run", () => {
  const top = [{ x: 0, y: 1 }, { x: 4, y: 2 }, null, { x: 12, y: 3 }, { x: 16, y: 4 }];
  const floor = top.map((point) => point && { x: point.x, y: 50 });
  assert.equal(outline([trace(top), trace(floor)]).match(/Z/g)?.length, 2);
  assert.equal(outline([trace([])]), "");
});

test("half-way through a change, a stacked layer's edge is only as long as at rest", () => {
  const edge = (thickness: number[]) => {
    const floor = thickness.map((_, i) => ({ x: i * 50, y: 100 }));
    return trace(thickRoof(thickness.map((worth, i) => ({ x: i * 50, y: 100 - worth * 10 })), floor));
  };
  const covered = (lines: { x: number }[][]) => lines.reduce((sum, run) => sum + run[run.length - 1].x - run[0].x, 0);
  const [old, next] = [edge([3, 2, 0, 0, 0, 0, 0, 0, 1, 2]), edge([3, 2, 0, 0, 0, 0, 0, 0, 1, 3])];
  assert.equal(covered(between(old, next)!(0.5)), covered(next));
  assert.ok(covered(next) < 450);
});
