import assert from "node:assert/strict";
import { test } from "node:test";
import type { Decision } from "../api/types.ts";
import { initialStreamState, streamReducer } from "../stream.ts";
import { heldBack, withOlder } from "./older.ts";

const order = (id: string, minute: number, status = "awaiting_approval") => ({ id, created_at: `2026-12-22T10:${String(minute).padStart(2, "0")}:00Z`, execution_status: status }) as Decision;

test("older pages follow the live list, once each, and an answer reaches them", () => {
  let state = streamReducer(initialStreamState, { type: "event", event: { event: "decision_created", data: order("new", 30) } });
  state = streamReducer(state, { type: "keep", decisions: [order("new", 30), order("old", 1), order("linked", 2)] });
  assert.deepEqual(withOlder(state.decisions, state.others, new Set(["new", "old"])).map((o) => o.id), ["new", "old"]);
  state = streamReducer(state, { type: "event", event: { event: "decision_updated", data: order("old", 1, "approved") } });
  assert.equal(state.others[0]?.execution_status, "approved");
  assert.equal(state.decisions.length, 1);
});

test("a reader further down is shown nothing newer", () => {
  const all = [order("c", 3), order("b", 2), order("a", 1)];
  assert.deepEqual(heldBack(all, all[1]!.created_at).map((o) => o.id), ["b", "a"]);
  assert.equal(heldBack(all, null).length, 3);
});

const status = (position: number) => ({ type: "event", event: { event: "stream_status", data: { running: false, position, total: 0, speed_ms: 900 } } }) as const;

test("a business that never played the sample keeps its orders over a lost connection; a reset still empties it", () => {
  let state = streamReducer(initialStreamState, status(0));
  state = streamReducer(state, { type: "keep", decisions: [order("old", 1)] });
  for (const connection of ["reconnecting", "open"] as const) state = streamReducer(state, { type: "connection", connection });
  state = streamReducer(state, status(0));
  assert.deepEqual([state.others.length, state.cleared, state.reconnects], [1, 0, 1]);
  state = streamReducer(state, status(0));
  assert.deepEqual([state.others.length, state.cleared], [0, 1]);
});

test("a fetched order replaces the held one, but never undoes an answer", () => {
  let state = streamReducer(initialStreamState, { type: "keep", decisions: [order("a", 1), order("b", 2, "approved")] });
  state = streamReducer(state, { type: "keep", decisions: [order("a", 1, "declined"), order("b", 2)] });
  assert.deepEqual(state.others.map((o) => o.execution_status), ["declined", "approved"]);
});

test("orders that waited beyond what was read again after a lost connection are not taken on trust", () => {
  const recent = Array.from({ length: 50 }, (_, i) => order(`r${i}`, 59 - i));
  let state = streamReducer(initialStreamState, { type: "seed", decisions: [...recent, order("waited", 2), order("answered", 1, "approved")] });
  state = streamReducer(state, { type: "connection", connection: "reconnecting" });
  state = streamReducer(state, { type: "seed", decisions: recent });
  assert.deepEqual([state.decisions.some((o) => o.id === "waited"), state.decisions.some((o) => o.id === "answered")], [false, true]);
  assert.deepEqual(state.others.map((o) => o.id), ["waited"]);
});

test("a filter that leaves only newer ones shows them rather than nothing", () => {
  const newer = [order("c", 3)];
  assert.equal(heldBack(newer, order("a", 1).created_at).length, 1);
});
