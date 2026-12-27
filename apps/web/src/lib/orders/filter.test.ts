import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseDots, chooseProblem, isChoosing, matches, NOTHING_CHOSEN, problemKey, tableSummary } from "./filter.ts";

test("the order summary counts folded rows and only actual starts, within the selection", () => {
  const statuses = ["no_action", "no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined"] as const;
  const rows = statuses.map((execution_status) => ({ execution_status }));
  assert.equal(tableSummary(rows), "7 in this table · 6 flagged · 1 waiting · 2 fixes started · 1 declined");
  assert.equal(tableSummary(rows.slice(5)), "2 in this table · 2 flagged · 0 waiting · 1 fix started · 1 declined");
});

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
