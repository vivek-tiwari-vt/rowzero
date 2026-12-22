import assert from "node:assert/strict";
import { test } from "node:test";
import { follows } from "./follow.ts";

const view = { scrollTop: 2500, clientHeight: 600 };

test("a new choice is scrolled to; a moved one only if it was in view", () => {
  assert.equal(follows(null, { at: 300, place: 5 }, 60, view), true);
  // Scrolled far from it: a colleague's answer above it does not pull the list back.
  assert.equal(follows({ at: 300, place: 5 }, { at: 240, place: 4 }, 60, view), false);
  assert.equal(follows({ at: 2600, place: 40 }, { at: 3200, place: 50 }, 60, view), true);
});

test("held-back rows move nothing: neither their arrival nor their showing", () => {
  assert.equal(follows({ at: 2600, place: 40 }, { at: 2600, place: 43 }, 60, view), false);
  assert.equal(follows({ at: 2600, place: 43 }, { at: 2780, place: 43 }, 60, view), false);
});
