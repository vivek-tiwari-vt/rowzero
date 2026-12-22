import assert from "node:assert/strict";
import { test } from "node:test";
import { rescored, whyFinding } from "./why.ts";

test("names the swap that helps, and says so when none does", () => {
  assert.equal(whyFinding(0.91, []), "No single usual value would lower the chance much");
  assert.equal(whyFinding(0.91, [{ name: "Cards tried", chanceIfUsual: 0.9 }]), "No single usual value would lower the chance much");
  assert.equal(whyFinding(0.91, [{ name: "Cards tried", chanceIfUsual: 0.12 }]), "If “Cards tried” were usual, the chance of trouble would be 12 in 100, not 91");
  assert.equal(rescored(0.754, 0.75), null);
  assert.equal(rescored(0.75, 0.58), "It has learned since: scored again now, this would be 58 in 100.");
});
