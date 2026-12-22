import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseDots, chooseProblem, isChoosing, matches, NOTHING_CHOSEN, problemKey } from "./filter.ts";

test("both choices narrow together and each can be let go", () => {
  assert.ok(matches(NOTHING_CHOSEN, "a", "x"));
  const dots = chooseDots(NOTHING_CHOSEN, ["a", "b"]);
  const both = chooseProblem(dots, "x");
  assert.ok(matches(both, "a", "x"));
  assert.ok(!matches(both, "a", "y"));
  assert.ok(!matches(both, "c", "x"));
  assert.equal(chooseProblem(both, "x").problem, null);
  assert.ok(!isChoosing(chooseDots(chooseDots(NOTHING_CHOSEN, ["a"]), [])));
});

test("a flagged order with a fine top answer counts under its likeliest problem", () => {
  const order = { execution_status: "awaiting_approval" as const, predicted_class: "ok", class_probabilities: { ok: 0.5, b: 0.2, c: 0.3 } };
  assert.equal(problemKey(order, ["ok"]), "c");
  assert.equal(problemKey({ ...order, execution_status: "no_action" }, ["ok"]), "fine");
});
