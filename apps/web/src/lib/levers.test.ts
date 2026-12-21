import assert from "node:assert/strict";
import { test } from "node:test";
import type { Lever } from "./api/types.ts";
import { applyCosts, choices, costKey, isDirty, optionValue } from "./levers.ts";
import { parseMoney } from "./money.ts";

const levers = [
  { column: "auth", options: [{ value: "none", direct_cost_usd: 0, friction_rate: 0, constraint_expr: "True" }, { value: "sms", direct_cost_usd: 0.06, friction_rate: 0.01, constraint_expr: "True" }] },
  { column: "hold", options: [{ value: 0, direct_cost_usd: 0, friction_rate: 0, constraint_expr: "True" }, { value: 15, direct_cost_usd: 0.4, friction_rate: 0.01, constraint_expr: "True" }] },
] as Lever[];

test("money accepts $1,200, 1200 and padded 12.5; rejects the rest", () => {
  assert.equal(parseMoney("$1,200"), 1200);
  assert.equal(parseMoney("1200"), 1200);
  assert.equal(parseMoney(" 12.5 "), 12.5);
  assert.equal(parseMoney(".5"), 0.5);
  for (const bad of ["", "abc", "-3", "1.2.3", "$"]) assert.equal(parseMoney(bad), null);
});

test("applyCosts changes only the typed options and reports unparseable ones", () => {
  const { levers: next, invalid } = applyCosts(levers, { [costKey("auth", "sms")]: "$0.10", [costKey("hold", 15)]: "oops" });
  assert.equal(next[0]?.options[1]?.direct_cost_usd, 0.1);
  assert.equal(next[1]?.options[1]?.direct_cost_usd, 0.4);
  assert.deepEqual(invalid, ["hold 15"]);
  assert.equal(levers[0]?.options[1]?.direct_cost_usd, 0.06);
});

test("isDirty compares parsed figures, so 0.06 typed as $0.060 is not a change", () => {
  assert.equal(isDirty(levers, {}), false);
  assert.equal(isDirty(levers, { [costKey("auth", "sms")]: "$0.060" }), false);
  assert.equal(isDirty(levers, { [costKey("auth", "sms")]: "0.07" }), true);
});

test("what-if choices add the row's current value when it is not an option; types round-trip", () => {
  assert.deepEqual(choices(levers[1] as Lever, 30).map((c) => c.value), ["30", "0", "15"]);
  assert.deepEqual(choices(levers[1] as Lever, 15).map((c) => c.value), ["0", "15"]);
  assert.equal(optionValue(levers[1] as Lever, "15"), 15);
  assert.equal(optionValue(levers[0] as Lever, "sms"), "sms");
});
