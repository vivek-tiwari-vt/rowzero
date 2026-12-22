import assert from "node:assert/strict";
import { test } from "node:test";
import { whyFinding } from "./why.ts";

test("names the swap that helps, and says so when none does", () => {
  assert.equal(whyFinding(0.91, []), "No single usual value would lower the chance much");
  assert.equal(whyFinding(0.91, [{ name: "Cards tried", chanceIfUsual: 0.9 }]), "No single usual value would lower the chance much");
  assert.equal(whyFinding(0.91, [{ name: "Cards tried", chanceIfUsual: 0.12 }]), "With the usual cards tried, the chance of trouble would be 12%, not 91%");
});
