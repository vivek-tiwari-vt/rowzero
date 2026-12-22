import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ActiveLearningLift,
  ActivityLine,
  Decision,
  PreemptionDrill,
  StreamEvent,
  StreamState,
  Telemetry,
  WorkspaceKpis,
} from "./api/types.ts";
import { initialStreamState, MAX_DECISIONS, parseStreamEvent, staleOrders, staleWaiting, streamReducer } from "./stream.ts";

const decision = (id: string, predicted = "ok") => ({ id, predicted_class: predicted }) as Decision;
const status = (position: number) => ({ running: true, position, total: 10, speed_ms: 900 }) as StreamState;

test("decision_created: newest first, deduped by id (the newer copy replaces in place)", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "decision_created", data: decision("a") } });
  state = streamReducer(state, { type: "event", event: { event: "decision_created", data: decision("b") } });
  assert.deepEqual(state.decisions.map((d) => d.id), ["b", "a"]);
  state = streamReducer(state, { type: "event", event: { event: "decision_created", data: decision("a", "late") } });
  assert.deepEqual(state.decisions.map((d) => [d.id, d.predicted_class]), [["b", "ok"], ["a", "late"]]);
});

test("decisions are capped at 5,000, dropping the oldest", () => {
  let state = initialStreamState;
  for (let i = 0; i < MAX_DECISIONS + 3; i += 1) {
    state = streamReducer(state, { type: "event", event: { event: "decision_created", data: decision(`d${i}`) } });
  }
  assert.equal(state.decisions.length, MAX_DECISIONS);
  assert.equal(state.decisions[0]?.id, `d${MAX_DECISIONS + 2}`);
  assert.equal(state.decisions.at(-1)?.id, "d3");
});

test("stream_status at position 0 clears decisions; later positions keep them", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "decision_created", data: decision("a") } });
  state = streamReducer(state, { type: "event", event: { event: "stream_status", data: status(4) } });
  assert.equal(state.decisions.length, 1);
  state = streamReducer(state, { type: "event", event: { event: "stream_status", data: status(0) } });
  assert.equal(state.decisions.length, 0);
});

test("a replay started again or a demo put back drops the orders and asks for them again; other lines do not", () => {
  const line = (kind: string, details = {}): StreamEvent => ({ event: "activity_added", data: { id: "l", kind, details } as ActivityLine });
  const held = streamReducer(initialStreamState, { type: "seed", decisions: [decision("gone"), decision("kept")] });
  for (const event of [line("replay_reset", { burst: false }), line("rules_changed", { restored: true })]) {
    // The position is that of the set-up demo, so the state of the replay says nothing.
    let state = streamReducer(streamReducer(held, { type: "event", event }), { type: "event", event: { event: "stream_status", data: status(160) } });
    assert.deepEqual([state.decisions, state.complete, state.cleared], [[], false, 1]);
    assert.ok(staleOrders({ type: "event", event }) && staleWaiting({ type: "event", event }));
    state = streamReducer(state, { type: "seed", decisions: [decision("kept")] });
    assert.deepEqual(state.decisions.map((d) => d.id), ["kept"]);
  }
  const rule = line("rules_changed", { changed: ["max_auto_action_cost_usd"] });
  assert.equal(streamReducer(held, { type: "event", event: rule }).decisions.length, 2);
  assert.ok(!staleOrders({ type: "event", event: rule }));
});

test("telemetry, kpis, lift, failover and errors land in their own fields", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "stream_error", data: { message: "boom" } } });
  assert.equal(state.error, "boom");
  state = streamReducer(state, { type: "event", event: { event: "stream_status", data: status(1) } });
  assert.equal(state.error, null);
  const only = (event: StreamEvent) => streamReducer(initialStreamState, { type: "event", event });
  assert.equal(only({ event: "finops_telemetry", data: { engine_used: "x" } as Telemetry }).telemetry?.engine_used, "x");
  assert.equal(only({ event: "workspace_kpis", data: { rows_scored: 3 } as WorkspaceKpis }).kpis?.rows_scored, 3);
  assert.equal(only({ event: "active_learning_lift", data: { anchor_count: 9 } as ActiveLearningLift }).lift?.anchor_count, 9);
  assert.equal(only({ event: "spot_failover_recovered", data: { recovery_ms: 5 } as PreemptionDrill }).failover?.recovery_ms, 5);
});

test("seed adds older decisions behind live ones without duplicating; replace swaps in place", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "decision_created", data: decision("live") } });
  state = streamReducer(state, { type: "seed", decisions: [decision("live", "stale"), decision("old")] });
  assert.deepEqual(state.decisions.map((d) => [d.id, d.predicted_class]), [["live", "ok"], ["old", "ok"]]);
  assert.equal(state.kpis, null);
  const kpis = { rows_scored: 7 } as WorkspaceKpis;
  state = streamReducer(state, { type: "seed", decisions: [], kpis });
  assert.equal(state.kpis?.rows_scored, 7);
  state = streamReducer(state, { type: "event", event: { event: "workspace_kpis", data: { rows_scored: 9 } as WorkspaceKpis } });
  state = streamReducer(state, { type: "seed", decisions: [], kpis });
  assert.equal(state.kpis?.rows_scored, 9);
  state = streamReducer(state, { type: "replace", decision: decision("old", "approved") });
  assert.equal(state.decisions[1]?.predicted_class, "approved");
});

test("parseStreamEvent rejects unknown names and bad JSON", () => {
  assert.deepEqual(parseStreamEvent("stream_error", '{"message":"x"}'), { event: "stream_error", data: { message: "x" } });
  assert.equal(parseStreamEvent("nope", "{}"), null);
  assert.equal(parseStreamEvent("stream_error", "{oops"), null);
});

test("only the rows of the latest decision event are fresh; other events keep them", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "decision_created", data: decision("a") } });
  assert.deepEqual(state.fresh, ["a"]);
  state = streamReducer(state, { type: "event", event: { event: "decision_created", data: decision("b") } });
  assert.deepEqual(state.fresh, ["b"]);
  state = streamReducer(state, { type: "event", event: { event: "workspace_kpis", data: { actions_executed: 0, net_value_saved_usd: 0, risky_rows: 0, rows_scored: 2 } } });
  assert.deepEqual(state.fresh, ["b"]);
  state = streamReducer(state, { type: "seed", decisions: [decision("old")] });
  assert.deepEqual(state.fresh, ["b"]);
  assert.deepEqual(streamReducer(state, { type: "clear" }).fresh, []);
});

test("after a lost connection the list is incomplete until read again, and what was read wins, in time order", () => {
  const at = (id: string, minute: number, status = "awaiting_approval") => ({ ...decision(id), created_at: `2026-12-21T10:${String(minute).padStart(2, "0")}:00Z`, execution_status: status }) as never;
  let state = streamReducer(initialStreamState, { type: "seed", decisions: [at("b", 2), at("a", 1)] });
  state = streamReducer(state, { type: "connection", connection: "reconnecting" });
  assert.equal(state.complete, false);
  state = streamReducer(state, { type: "connection", connection: "open" });
  assert.equal(state.complete, false);
  state = streamReducer(state, { type: "seed", decisions: [at("c", 3), at("b", 2, "approved"), at("a", 1)] });
  assert.deepEqual(state.decisions.map((d) => [d.id, d.execution_status]), [["c", "awaiting_approval"], ["b", "approved"], ["a", "awaiting_approval"]]);
  assert.equal(state.complete, true);
});
