import assert from "node:assert/strict";
import { test } from "node:test";
import { waterfall, waterfallFigures } from "../layout/waterfall.ts";
import { changeSentence, costParts, inSentence, shownAnswers, sliderRange, whatSeemsWrong, worthSteps } from "./change.ts";

const bad = { problem: "Stolen card", safe: false, share: 0.91 };

test("the sentence says what changed", () => {
  assert.equal(changeSentence([], bad, bad), "");
  assert.equal(changeSentence(["distance at 420 km"], bad, { problem: "Real order", safe: true, share: 0.8 }), "With distance at 420 km, this would look fine.");
  assert.equal(changeSentence(["a", "b"], bad, { ...bad, share: 0.4 }), "With a and b, this would still look like “Stolen card”, 40 in 100 instead of 91.");
  assert.match(changeSentence(["a"], bad, { ...bad }), /as before\.$/);
  assert.match(changeSentence(["a"], bad, { problem: "Fake accounts", safe: false, share: 0.6 }), /look like “Fake accounts” instead, 60 in 100\.$/);
});

test("a slider always holds the present value and has a width", () => {
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 300; run += 1) {
    const current = Math.round(random() * 2000 - 500);
    const seen = Array.from({ length: Math.floor(random() * 5) }, () => random() * 900);
    const range = sliderRange(current, seen, random() < 0.5 ? null : random() * 100);
    assert.ok(range.min <= current && current <= range.max && range.max > range.min && range.step > 0);
  }
  assert.deepEqual(sliderRange(0, [], null), { min: 0, max: 1, step: 1 });
});

test("the steps add up to the worth", () => {
  const [kept, direct, friction, worth] = worthSteps({ delta_ev_usd: 49, total_cost_usd: 6, direct_cost_usd: 2 });
  assert.equal(kept!.value - direct!.value - friction!.value, worth!.value);
});

test("two sentences, and names read inside them", () => {
  assert.deepEqual(whatSeemsWrong("Fake accounts", "very likely", []), ["The problem is very likely “Fake accounts”.", "No single value is far outside what is usual."]);
  assert.equal(whatSeemsWrong("X", "may be", ["a", "b"])[1], "What stands out: a and b.");
  assert.equal(inSentence("Distance from home"), "distance from home");
  assert.equal(inSentence("GPU memory"), "GPU memory");
});

test("the answer after a change always has a bar", () => {
  const before = { legit: 0.02, a: 0.62, b: 0.2, c: 0.1, d: 0.06 };
  assert.deepEqual(shownAnswers(Object.keys(before), before, before, null), ["a", "b", "c", "d"]);
  assert.deepEqual(shownAnswers(Object.keys(before), before, { legit: 0.9 }, "legit"), ["a", "b", "c", "legit"]);
  assert.deepEqual(shownAnswers(Object.keys(before), before, { legit: 0.05 }, "legit"), ["a", "b", "c", "legit"]);
});

test("nothing compared, nothing claimed", () => {
  assert.deepEqual(whatSeemsWrong("X", "may be", null), ["The problem may be “X”."]);
});

test("the cents of a cost add up, in the parts and in the worth's steps", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const cent = (value: number) => Math.round(value * 100);
  for (let run = 0; run < 500; run += 1) {
    const direct = random() * (run % 2 ? 5 : 400);
    const fix = { direct_cost_usd: direct, total_cost_usd: direct + random() * 20, delta_ev_usd: random() * 500 - 100 };
    const parts = costParts(fix);
    assert.equal(cent(parts.direct) + cent(parts.trouble), cent(parts.total));
    const [kept, paid, trouble, worth] = worthSteps(fix).map((step) => cent(step.value));
    assert.equal(kept! - paid! - trouble!, worth);
  }
});

test("the chart prints the same cents as the sentence, above ten dollars too", () => {
  const steps = worthSteps({ direct_cost_usd: 12.4, total_cost_usd: 27.7, delta_ev_usd: 52.9 });
  assert.deepEqual(waterfallFigures(waterfall(steps).bars, "usd"), ["+$80.60", "−$12.40", "−$15.30", "= $52.90"]);
});
