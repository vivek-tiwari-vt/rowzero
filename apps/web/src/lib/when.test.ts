import assert from "node:assert/strict";
import { test } from "node:test";
import { dayTime } from "./when.ts";

test("times are UTC and say so; a bad one is not shown as a date", () => {
  assert.equal(dayTime("2026-12-21T23:05:00+02:00"), "21 Dec, 21:05 UTC");
  assert.equal(dayTime(""), "time not recorded");
});
