import assert from "node:assert/strict";
import { test } from "node:test";
import { stackToasts, toastMs } from "./toasts.ts";

test("a toast stays 4 s and 40 ms a letter, never over 10 s", () => {
  assert.equal(toastMs(""), 4000);
  assert.equal(toastMs("a".repeat(50)), 6000);
  assert.equal(toastMs("a".repeat(500)), 10000);
});

test("loop: the same words count up once, nothing is lost and the newest keeps its place", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 100; run += 1) {
    const toasts = Array.from({ length: random(12) }, (_, id) => ({ id, tone: "safe", title: `t${random(3)}`, detail: "d" }));
    const stacked = stackToasts(toasts);
    assert.equal(stacked.reduce((sum, one) => sum + one.times, 0), toasts.length);
    assert.equal(new Set(stacked.map((one) => one.key)).size, stacked.length);
    assert.deepEqual(stacked.map((one) => one.toast.id), toasts.filter((t, i) => toasts.findIndex((o) => o.title === t.title) === i).map((t) => t.id));
    for (const one of stacked) assert.equal(one.ids.length, one.times);
  }
});
