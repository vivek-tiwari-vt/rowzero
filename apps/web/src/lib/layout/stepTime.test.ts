import assert from "node:assert/strict";
import { test } from "node:test";
import { stepTime } from "./timeline.ts";

test("short runs read in milliseconds, long ones in one unit for the whole column", () => {
  assert.equal(stepTime(5, 9_999), "5.0 ms");
  assert.equal(stepTime(2_400, 60_000), "2\u00a0s");
  assert.equal(stepTime(2_400_000, 3_000_000), "40\u00a0min");
  assert.equal(stepTime(7_200_000, 40_000_000), "2\u00a0h");
  assert.equal(stepTime(12, 700_000), "<\u00a01\u00a0min");
  assert.equal(stepTime(0, 700_000), "0\u00a0min");
});

test("a time too short to measure is said so, and no time is zero", () => {
  assert.equal(stepTime(0.004, 17), "under 0.1\u00a0ms");
  assert.equal(stepTime(0, 17), "0 ms");
});
