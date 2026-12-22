import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityKind, Decision } from "./api/types.ts";
import { initialStreamState, staleBusinesses, streamReducer, waitingCount, type StreamSignal } from "./stream.ts";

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

test("the waiting count is shown only when everything stored is loaded", () => {
  assert.equal(waitingCount(initialStreamState), null);
  assert.equal(waitingCount(streamReducer(initialStreamState, { type: "seed", decisions: orders(20) })), 20);
  assert.equal(waitingCount(streamReducer(initialStreamState, { type: "seed", decisions: orders(50) })), null);
});
