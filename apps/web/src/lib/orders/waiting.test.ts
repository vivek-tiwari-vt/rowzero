import assert from "node:assert/strict";
import { test } from "node:test";
import { approveLabel, costLine, decidedText, stepsOf } from "./waiting.ts";

test("why it waits, started or was only noted", () => {
  assert.equal(decidedText({ by: "limit", limit_usd: 50 }, "awaiting_approval"), "Waits for you: over your $50 limit");
  assert.equal(decidedText({ by: "limit", limit_usd: 2.5 }, "awaiting_approval"), "Waits for you: over your $2.50 limit");
  assert.equal(decidedText({ by: "automation" }, "auto_executed"), "Started by your rule");
  assert.equal(decidedText({ by: "mode" }, "shadow_logged"), "Only noted: it is only watching");
  assert.equal(decidedText({ by: "stop" }, "approved"), "Waited for you: everything is stopped");
  assert.equal(decidedText(null, "awaiting_approval"), "Waits for you");
  assert.equal(decidedText(null, "no_action"), "");
});

test("what approving costs, with both parts when the limit counts more than is paid", () => {
  assert.equal(approveLabel(0), "Approve");
  assert.equal(approveLabel(2.5), "Approve for $2.50");
  assert.equal(costLine({ direct_cost_usd: 0.58, total_cost_usd: 58.36 }), "$0.58 to pay and $57.78 for the trouble it causes: $58.36 in all.");
  assert.equal(costLine({ direct_cost_usd: 2, total_cost_usd: 2 }), null);
});

test("steps start in order, measured from the run's start", () => {
  const span = (id: string, at: string, parent: string | null) => ({ id, name: "save" as const, started_at: at, duration_ms: 1, parent_id: parent, error: null, part: "api" as const, attributes: {} });
  const run = { started_at: "2026-12-21T10:00:00.000Z", spans: [span("b", "2026-12-21T10:00:00.010Z", "a"), span("a", "2026-12-21T10:00:00.000Z", null)] };
  assert.deepEqual(stepsOf(run as never).map((step) => [step.id, step.startMs, step.depth]), [["a", 0, 0], ["b", 10, 1]]);
});
