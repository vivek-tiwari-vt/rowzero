import assert from "node:assert/strict";
import { test } from "node:test";
import { classIdentity, classToken, divInk, divStep, divToken, rampInk, rampStep, rampToken, toneToken, cssVar, type DivStep, type RampStep } from "./palette.ts";

test("risky classes take series slots in order, safe classes wear series-none", () => {
  const identity = classIdentity(["ok", "fraud", "chargeback", "review"], ["ok"]);
  assert.deepEqual(identity, { ok: "series-none", fraud: "series-1", chargeback: "series-2", review: "series-3" });
});

test("the seventh risky class onward wears series-none", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const identity = classIdentity(names, []);
  assert.deepEqual(names.map((name) => identity[name]), ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-none", "series-none"]);
});

test("loop: safe classes are always series-none, risky classes get distinct slots in list order", () => {
  for (let count = 0; count <= 9; count += 1) {
    for (let safeCount = 0; safeCount <= count; safeCount += 1) {
      const names = Array.from({ length: count }, (_, index) => `class-${index}`);
      const safe = names.slice(0, safeCount);
      const identity = classIdentity(names, safe);
      const risky = names.filter((name) => !safe.includes(name));
      for (const name of safe) assert.equal(identity[name], "series-none");
      risky.forEach((name, index) => assert.equal(identity[name], index < 6 ? `series-${index + 1}` : "series-none"));
    }
  }
  assert.equal(classToken(classIdentity(["a"], []), "unlisted"), "series-none");
});

test("sequential steps: null is 0, the domain ends are 1 and 7, the rest is stepped", () => {
  assert.equal(rampStep(null, [0, 1]), 0);
  assert.equal(rampStep(0, [0, 1]), 1);
  assert.equal(rampStep(-5, [0, 1]), 1);
  assert.equal(rampStep(1, [0, 1]), 7);
  assert.equal(rampStep(9, [0, 1]), 7);
  const cases: [number, RampStep][] = [[0.14, 1], [0.15, 2], [0.5, 4], [0.85, 6], [0.86, 7], [0.99, 7]];
  for (const [value, step] of cases) assert.equal(rampStep(value, [0, 1]), step, String(value));
  assert.equal(rampStep(3, [3, 3]), 1);
});

test("a value never reaches step 0 and steps never decrease with the value", () => {
  let last = 0;
  for (let i = 0; i <= 200; i += 1) {
    const step = rampStep(i / 200, [0, 1]);
    assert.ok(step >= 1 && step <= 7);
    assert.ok(step >= last);
    last = step;
  }
});

test("diverging steps: zero is neutral, magnitude picks one of three, sign picks the side, null stays null", () => {
  assert.equal(divStep(null, 100), null);
  assert.equal(divStep(0, 100), 0);
  const cases: [number, DivStep][] = [[1, 1], [33, 1], [34, 2], [66, 2], [67, 3], [100, 3], [250, 3], [-1, -1], [-50, -2], [-100, -3]];
  for (const [value, step] of cases) assert.equal(divStep(value, 100), step, String(value));
  assert.equal(divStep(5, 0), 0);
});

test("token keys and ink", () => {
  assert.equal(rampToken("heat", 3), "heat-3");
  assert.equal(rampToken("cool", 0), "cool-0");
  assert.equal(divToken(-3), "div-neg-3");
  assert.equal(divToken(0), "div-0");
  assert.equal(divToken(2), "div-pos-2");
  for (const step of [0, 1, 2, 3, 4] as const) assert.equal(rampInk(step), "ramp-ink-low");
  for (const step of [5, 6, 7] as const) assert.equal(rampInk(step), "ramp-ink-high");
  for (const step of [-2, -1, 0, 1, 2] as const) assert.equal(divInk(step), "ramp-ink-low");
  for (const step of [-3, 3] as const) assert.equal(divInk(step), "ramp-ink-high");
  assert.equal(cssVar("heat-3"), "var(--heat-3)");
  assert.equal(toneToken("neutral"), "text-muted");
  assert.equal(toneToken("critical"), "status-critical");
});
