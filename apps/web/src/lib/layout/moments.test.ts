import assert from "node:assert/strict";
import { test } from "node:test";
import { nameSides, pins, placeMoments } from "./moments.ts";

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const many = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));

const moment = (at: number) => ({ id: `${at}`, at, name: "Limit changed", text: "" });
const places = (whens: number[], times: number[], from?: number) => placeMoments(whens.map(moment), times, from).map((one) => one.index);

test("a moment between two orders stands between them by its time; after the last it stands on the last", () => {
  const orders = [100, 200, 300];
  assert.deepEqual(places([100, 150, 275], orders), [0, 0.5, 1.75]);
  assert.deepEqual(places([300, 999], orders), [2, 2]);
  assert.deepEqual(places([99], orders), []);
  assert.deepEqual(places([5], []), []);
  assert.deepEqual(places([100, 101], [100, 100]), [1, 1]);
});

test("in hours it stands at the point of its own hour, the first hour and the last included", () => {
  const starts = [0, 60, 120];
  const middles = starts.map((start) => start + 30);
  assert.deepEqual(places([10, 30, 90, 150, 170], middles, 0), [0, 0, 1, 2, 2]);
  for (let at = 0; at < 180; at += 1) {
    const [index] = places([at], middles, 0);
    assert.ok(Math.abs(index - Math.floor(at / 60)) <= 0.5, `${at} stands at ${index}`);
  }
});

test("loop: pins are apart, none is lost, and no name touches another or leaves the chart", () => {
  for (let run = 0; run < 400; run += 1) {
    const count = 2 + Math.floor(random() * 60);
    const times = many(count, (index) => index * 100);
    const moments = many(Math.floor(random() * 12), (id) => ({ id: `${id}`, at: random() * count * 100, name: "x", text: "" }));
    const placed = placeMoments(moments, times);
    const found = pins(placed, (index) => 40 + (index / (count - 1)) * 270);
    assert.equal(found.reduce((sum, pin) => sum + pin.held.length, 0), moments.length);
    found.forEach((pin, i) => i && assert.ok(pin.x - found[i - 1].x >= 24));
    const widths = found.map(() => 20 + random() * 120);
    const boxes = nameSides(found.map((pin) => pin.x), widths, 0, 326).flatMap((side, i) => (side ? [side === "right" ? [found[i].x + 12, found[i].x + 12 + widths[i]] : [found[i].x - 12 - widths[i], found[i].x - 12]] : []));
    boxes.forEach(([from, to], i) => {
      assert.ok(from >= 0 && to <= 326);
      if (i) assert.ok(from >= boxes[i - 1][1]);
      found.forEach((pin) => assert.ok(to <= pin.x - 8 || from >= pin.x + 8));
    });
  }
});
