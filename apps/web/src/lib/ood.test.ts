import assert from "node:assert/strict";
import { test } from "node:test";
import { oodBand } from "./ood.ts";

test("band edges with the 0.78 policy threshold", () => {
  assert.equal(oodBand(0, 0.78), "nominal");
  assert.equal(oodBand(0.5499, 0.78), "nominal");
  assert.equal(oodBand(0.55, 0.78), "watch");
  assert.equal(oodBand(0.7799, 0.78), "watch");
  assert.equal(oodBand(0.78, 0.78), "drift");
  assert.equal(oodBand(1, 0.78), "drift");
});

test("the upper edge follows the policy", () => {
  assert.equal(oodBand(0.7, 0.65), "drift");
  assert.equal(oodBand(0.7, 0.9), "watch");
});
