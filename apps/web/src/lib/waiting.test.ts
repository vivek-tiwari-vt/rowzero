import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityKind, Decision } from "./api/types.ts";
import { initialStreamState, staleBusinesses, staleWaiting, streamReducer, type StreamSignal } from "./stream.ts";

const added = (kind: ActivityKind, id: string) => ({ type: "event" as const, event: { event: "activity_added" as const, data: { id, kind } as never } });
const orders = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `d${i}`, execution_status: "awaiting_approval" }) as Decision);

test("checked orders do not push out the lines that ring", () => {
  let state = streamReducer(initialStreamState, added("stop_pressed", "s"));
  for (let i = 0; i < 60; i += 1) state = streamReducer(state, added("order_checked", `o${i}`));
  assert.deepEqual(state.activity.map((line) => line.id), ["s"]);
});

test("a stop, a release or a new connection asks for the businesses again", () => {
  assert.ok(staleBusinesses(added("stop_pressed", "a")));
  assert.ok(staleBusinesses(added("stop_released", "b")));
  assert.ok(staleBusinesses({ type: "connection", connection: "open" }));
  assert.ok(!staleBusinesses(added("order_checked", "c") as StreamSignal));
  assert.ok(!staleBusinesses({ type: "connection", connection: "reconnecting" }));
});

test("an answered order is replaced where it is, never listed twice", () => {
  const seeded = streamReducer(initialStreamState, { type: "seed", decisions: orders(3) });
  const updated = (id: string) => ({ type: "event" as const, event: { event: "decision_updated" as const, data: { id, execution_status: "approved" } as Decision } });
  const next = streamReducer(seeded, updated("d1"));
  assert.deepEqual(next.decisions.map((d) => [d.id, d.execution_status]), [["d0", "awaiting_approval"], ["d1", "approved"], ["d2", "awaiting_approval"]]);
  assert.equal(streamReducer(seeded, updated("older")).decisions.length, 3);
});

test("a new or answered order asks how many wait again", () => {
  assert.ok(staleWaiting({ type: "event", event: { event: "decision_created", data: {} as Decision } }));
  assert.ok(staleWaiting({ type: "event", event: { event: "decision_updated", data: {} as Decision } }));
  assert.ok(!staleWaiting(added("order_checked", "c")));
});

test("every new line moves `latest`, also one that does not ring", () => {
  const kinds: ActivityKind[] = ["order_checked", "fix_approved", "delivery_sent", "app_switched", "replay_paused", "fix_declined", "stop_pressed"];
  for (const kind of kinds) {
    assert.equal(streamReducer(initialStreamState, added(kind, kind)).latest, kind);
  }
});
