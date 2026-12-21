import assert from "node:assert/strict";
import { test } from "node:test";
import type { Decision, RescueAction } from "./api/types.ts";
import { actionsOf, atRiskUsd, canApprove, describeChanges, executedIndex, maxDeltaEv, modeOptions, stateView, teachSummary } from "./decision.ts";

const action = (changes: RescueAction["changes"]) => ({ changes }) as RescueAction;

test("every execution status has a label and a tone; nominal has no hue", () => {
  assert.deepEqual(stateView("no_action"), { label: "Nominal", tone: "neutral", done: false });
  assert.equal(stateView("awaiting_approval").label, "Needs review");
  assert.equal(stateView("shadow_logged").tone, "warn");
  assert.equal(stateView("no_viable_action").tone, "critical");
  assert.equal(stateView("approved").done, true);
  assert.equal(stateView("auto_executed").label, "Auto-executed");
});

test("only awaiting and shadow-logged decisions can be approved", () => {
  assert.equal(canApprove("awaiting_approval"), true);
  assert.equal(canApprove("shadow_logged"), true);
  for (const status of ["no_action", "no_viable_action", "auto_executed", "approved"] as const) {
    assert.equal(canApprove(status), false);
  }
});

test("actions are the recommendation then alternatives, capped at three; none without a recommendation", () => {
  const [a, b, c, d] = [action({ x: 1 }), action({ x: 2 }), action({ x: 3 }), action({ x: 4 })];
  assert.equal(actionsOf({ recommended_action: a ?? null, alternative_actions: [b, c, d] as RescueAction[] }).length, 3);
  assert.deepEqual(actionsOf({ recommended_action: null, alternative_actions: [b as RescueAction] }), []);
});

test("executedIndex finds the executed action by its changes", () => {
  const decision = {
    recommended_action: action({ auth: "sms", hold: 15 }),
    alternative_actions: [action({ auth: "3ds" })],
    executed_action: action({ auth: "3ds" }),
  } as Pick<Decision, "recommended_action" | "alternative_actions" | "executed_action">;
  assert.equal(executedIndex(decision), 1);
  assert.equal(executedIndex({ ...decision, executed_action: null }), -1);
  assert.equal(executedIndex({ ...decision, executed_action: action({ auth: "sms" }) }), -1);
});

test("changes read from the row's current value to the new one", () => {
  assert.deepEqual(describeChanges({ hub: "YYZ", hold: 15 }, { hub: "EWR", hold: null }), [
    { column: "hub", from: "EWR", to: "YYZ" },
    { column: "hold", from: "none", to: "15" },
  ]);
});

test("at-risk dollars are value times the chance of an unsafe outcome", () => {
  assert.equal(atRiskUsd(1000, 0.25), 750);
});

test("the autonomous segment carries the policy limit", () => {
  assert.equal(modeOptions(5)[2]?.label, "Autonomous up to $5");
  assert.equal(modeOptions(2.5)[2]?.label, "Autonomous up to $2.50");
});

test("teach summary states before, after and lift, and copes with missing figures", () => {
  assert.equal(
    teachSummary({ f1_before: 0.61, f1_after: 0.7, validation_rows: 40 }),
    "Holdout Macro-F1 went from 0.610 to 0.700, a lift of +0.090, over 40 validation rows.",
  );
  assert.match(teachSummary({ f1_before: null, f1_after: 0.7, validation_rows: 40 }), /from not available to 0\.700, over/);
  assert.match(teachSummary({ f1_before: 0.7, f1_after: 0.65, validation_rows: 1 }), /lift of −0\.050/);
});

test("maxDeltaEv is the largest magnitude among recommended actions, 0 without one", () => {
  const rescue = (delta: number) => ({ recommended_action: { delta_ev_usd: delta } as RescueAction });
  assert.equal(maxDeltaEv([]), 0);
  assert.equal(maxDeltaEv([{ recommended_action: null }]), 0);
  assert.equal(maxDeltaEv([rescue(120), rescue(-450), rescue(300), { recommended_action: null }]), 450);
  for (let count = 0; count <= 30; count += 1) {
    const deltas = Array.from({ length: count }, (_, at) => (at % 2 === 0 ? 1 : -1) * (at * 37 + 5));
    const expected = deltas.length === 0 ? 0 : Math.max(...deltas.map(Math.abs));
    assert.equal(maxDeltaEv(deltas.map(rescue)), expected);
  }
});
