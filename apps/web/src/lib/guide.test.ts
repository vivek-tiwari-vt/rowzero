import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDE_SEEN, GUIDE_STEPS, LAST_STEP, clampStep, moveStep, shouldOpen } from "./guide.ts";

test("step ids are unique and every route is a screen", () => {
  const ids = GUIDE_STEPS.map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const step of GUIDE_STEPS) assert.ok(["/", "/arena", "/connect", "/finops"].includes(step.route), step.id);
});

test("every step has a title and a body", () => {
  for (const step of GUIDE_STEPS) {
    assert.ok(step.title.length > 0 && step.body.length > 0, step.id);
  }
});

test("the first and last steps have no target", () => {
  assert.equal(GUIDE_STEPS[0].target, false);
  assert.equal(GUIDE_STEPS[LAST_STEP].target, false);
});

test("stepping stops at both ends", () => {
  assert.equal(moveStep(0, -1), 0);
  assert.equal(moveStep(0, 1), 1);
  assert.equal(moveStep(LAST_STEP, 1), LAST_STEP);
  assert.equal(clampStep(-4), 0);
  assert.equal(clampStep(99), LAST_STEP);
});

test("it opens on a first visit and on ?guide=1, not after it was seen", () => {
  assert.equal(shouldOpen(null, null), true);
  assert.equal(shouldOpen(GUIDE_SEEN, null), false);
  assert.equal(shouldOpen(GUIDE_SEEN, "1"), true);
  assert.equal(shouldOpen(GUIDE_SEEN, "0"), false);
});
