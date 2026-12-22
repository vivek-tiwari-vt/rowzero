import assert from "node:assert/strict";
import { test } from "node:test";
import { atRest, endsOf, readBrief, readOne, readOver, redrawn, step, stretchForKey, stretchSaid, stripTexts, type Act, type Gesture, type Reading } from "./stretch.ts";

let seed = 11;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const many = <T>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));
const play = (acts: Act[], from: Gesture = atRest(null)) => acts.reduce(step, from);
const at = (type: "down" | "move", x: number, y = 0, index = Math.round(x / 10), pointer = 1): Act => (type === "down" ? { type, pointer, x, y, index } : { type, pointer, x, y, index, isHeld: true });
const span = (from: number, to: number) => `Points ${from + 1} to ${to + 1}`;
const reading = (kind: Reading["kind"], counts?: number[]): Reading => ({ kind, span, step: "hour", over: counts && { counts, one: "order", many: "orders" } });
const said = (cells: { label: string; value: string }[]) => cells.map((cell) => `${cell.label}: ${cell.value}`);

test("a press that goes up or down the page never becomes a stretch, whatever it does within 8 px sideways", () => {
  for (let run = 0; run < 300; run += 1) {
    const x = random() * 300;
    const acts: Act[] = [at("down", x)];
    for (let y = 0; y < 200; y += 10) acts.push(at("move", x + (random() - 0.5) * 15, y));
    assert.equal(play(acts).live, null);
  }
});

test("a sideways drag selects from where it began to the point under the pointer, in both directions", () => {
  assert.deepEqual(play([at("down", 50), at("move", 90)]).live, { anchor: 5, head: 9 });
  assert.deepEqual(endsOf(play([at("down", 90), at("move", 20)]).live!), [2, 9]);
});

test("letting go keeps it, losing the pointer puts back the one before, a tap changes nothing", () => {
  const first = play([at("down", 50), at("move", 90), { type: "up", pointer: 1 }]);
  assert.deepEqual(first, atRest({ anchor: 5, head: 9 }));
  assert.deepEqual(play([at("down", 10), at("move", 40), { type: "cancel", pointer: 1 }], first), first);
  assert.deepEqual(play([at("down", 10), { type: "up", pointer: 1 }], first), first);
  const lost = play([at("down", 10), at("move", 40), { type: "move", pointer: 1, x: 80, y: 0, index: 8, isHeld: false }], first);
  assert.deepEqual(lost, atRest({ anchor: 1, head: 4 }));
});

test("a second finger is not listened to", () => {
  const one = play([at("down", 50), at("move", 90)]);
  assert.equal(step(one, at("down", 10, 0, 1, 2)), one);
  assert.equal(step(one, at("move", 10, 0, 1, 2)), one);
  assert.equal(step(one, { type: "up", pointer: 2 }), one);
});

test("moving within one point gives the same object back, so nothing is written to the page", () => {
  const one = play([at("down", 50), at("move", 90)]);
  assert.equal(step(one, at("move", 92, 0, 9)), one);
});

test("orders that arrive during a drag do not end it: it holds on to the order it began at", () => {
  const numbers = (from: number, count: number) => many(count, (index) => String(from + index));
  const drag = play([at("down", 50), at("move", 90)]);
  assert.deepEqual(redrawn(drag, numbers(1, 50), numbers(1, 51), null).live, { anchor: 5, head: 9 });
  // The newest 50: one came, so every order stands one place further left.
  const moved = redrawn(drag, numbers(1, 50), numbers(2, 50), null);
  assert.deepEqual(moved.live, { anchor: 4, head: 9 });
  assert.deepEqual(step(moved, at("move", 100)).live, { anchor: 4, head: 10 });
  const kept = { anchor: 1, head: 2 };
  assert.deepEqual(redrawn(drag, numbers(1, 50), numbers(20, 50), kept), atRest(kept));
  assert.deepEqual(redrawn(drag, numbers(1, 50), numbers(1, 7), null).live, { anchor: 5, head: 6 });
  assert.deepEqual(redrawn(play([at("down", 50)]), numbers(1, 50), numbers(1, 51), kept).live, kept);
});

test("Shift with the arrows grows and shrinks from one end and stays on the chart", () => {
  const key = (name: string, extra = {}) => ({ key: name, shiftKey: true, ...extra });
  assert.deepEqual(stretchForKey(key("ArrowRight"), null, 3, 8), { anchor: 3, head: 4 });
  assert.deepEqual(stretchForKey(key("ArrowLeft"), { anchor: 3, head: 4 }, 4, 8), { anchor: 3, head: 3 });
  assert.deepEqual(stretchForKey(key("End"), { anchor: 3, head: 4 }, 4, 8), { anchor: 3, head: 7 });
  assert.deepEqual(stretchForKey(key("ArrowRight"), { anchor: 3, head: 7 }, 7, 8), { anchor: 3, head: 7 });
  // The person walked away without Shift: the next one starts where they are.
  assert.deepEqual(stretchForKey(key("ArrowRight"), { anchor: 3, head: 4 }, 6, 8), { anchor: 6, head: 7 });
  assert.equal(stretchForKey(key("ArrowRight", { metaKey: true }), null, 3, 8), null);
  assert.equal(stretchForKey({ key: "ArrowRight", shiftKey: false }, null, 3, 8), null);
  assert.equal(stretchForKey(key("ArrowRight"), null, 0, 1), null);
});

test("amounts add up; averages are weighed by how many orders are behind each point", () => {
  assert.deepEqual(said(readOne([100, 300, 200], [0, 2], reading("amount", [1, 3, 2]), "usd")), ["Total: $600", "Per order: $100", "First to last: up $100"]);
  assert.deepEqual(said(readOne([0.5, 0.9], [0, 1], reading("level", [30, 10]), "percent")), ["Average: 60%", "First to last: up 40 points", "Low to high: 50% to 90%"]);
});

test("a total so far says only what was added in the stretch, never a sum of totals", () => {
  const worth = [100, 250, 250, 600];
  assert.deepEqual(said(readOne(worth, [1, 3], reading("running", [8, 8, 8, 9]), "usd")), ["Added: +$500", "Per order: +$20", "Reached: $600"]);
  for (let run = 0; run < 200; run += 1) {
    const steps = many(2 + Math.floor(random() * 30), () => Math.round(random() * 90));
    let sum = 0;
    const totals = steps.map((value) => (sum += value));
    const cut = Math.floor(random() * (steps.length - 1));
    const added = steps.slice(cut).reduce((a, b) => a + b, 0);
    assert.equal(readBrief(totals, [cut, steps.length - 1], reading("running"), "usd"), added ? `+$${added.toLocaleString("en-US")}` : "$0");
  }
});

test("a percentile is never added or averaged", () => {
  assert.deepEqual(said(readOne([120, 80, 400], [0, 2], reading("spread"), "ms")), ["Lowest: 80 ms", "Highest: 400 ms", "First to last: up 280 ms"]);
});

test("gaps are left out and counted; nothing measured says so in every cell", () => {
  assert.equal(readOver([[1, null, 3, 4]], [0, 2], reading("amount", [10, 10, 10, 10])), "30 of 40 orders, 1 of 3 points not measured");
  assert.equal(readOver([[1, 2]], [0, 1], reading("amount", [10, 10])), "20 orders");
  assert.deepEqual(new Set(readOne([null, null], [0, 1], reading("level"), "ms").map((cell) => cell.value)), new Set(["not measured"]));
  assert.equal(readBrief([null, 5, 9], [1, 2], reading("running"), "count"), "not measured");
});

test("one point and equal values", () => {
  assert.deepEqual(said(readOne([5, 7], [1, 1], reading("amount"), "count")), ["Total: 7", "Per hour: 7", "First to last: no change"]);
  assert.deepEqual(said(readOne([7, 7, 7], [0, 2], reading("level"), "ms")), ["Average: 7.0 ms", "First to last: no change", "Low to high: 7.0 ms"]);
});

test("the strip has as many texts at rest, for a part and for no points, and says how to begin only at rest", () => {
  const amount = reading("amount", [8, 8, 8]);
  const rest = stripTexts([[1, 2, 3]], null, 3, amount, "count");
  assert.deepEqual(rest, ["Points 1 to 3", "24 orders. Drag to read a part", "6", "0.25", "up 2"]);
  const part = stripTexts([[1, 2, 3]], [1, 2], 3, amount, "count");
  assert.deepEqual(part, ["Points 2 to 3", "16 of 24 orders", "5", "0.31", "up 1"]);
  assert.equal(stripTexts([[]], null, 0, amount, "count").length, rest.length);
  assert.deepEqual(stripTexts([[1, 2], [3, null]], [0, 1], 2, reading("amount"), "count"), ["Points 1 to 2", "1 of 2 points not measured, total", "3", "3"]);
  assert.equal(stretchSaid([[1, 2, 3]], [1, 2], amount, "count", ["Orders"]), "Points 2 to 3, 16 of 24 orders: Total 5, Per order 0.31, First to last up 1");
});
