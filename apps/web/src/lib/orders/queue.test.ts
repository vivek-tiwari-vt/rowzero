import assert from "node:assert/strict";
import { test } from "node:test";
import type { Decision } from "../api/types.ts";
import { initialStreamState, streamReducer, type StreamViewState } from "../stream.ts";
import { heldOrder, nextWaiting } from "./queue.ts";

const order = (id: string, execution_status: Decision["execution_status"] = "awaiting_approval") => ({ id, execution_status }) as Decision;
const arrive = (state: StreamViewState, decision: Decision) => streamReducer(state, { type: "event", event: { event: "decision_created", data: decision } });

test("the order being read stays while others arrive, and after it is answered elsewhere", () => {
  let state = arrive(initialStreamState, order("reading"));
  const held = heldOrder(state.decisions, null)!.id;
  state = arrive(state, order("just-arrived"));
  assert.equal(heldOrder(state.decisions, held)!.id, "reading");
  state = streamReducer(state, { type: "replace", decision: order("reading", "approved") });
  assert.equal(heldOrder(state.decisions, held)!.id, "reading");
  assert.equal(heldOrder(state.decisions, "gone")!.id, "just-arrived");
});

test("the neighbours skip what does not wait", () => {
  const all = [order("a"), order("b", "approved"), order("c")];
  assert.equal(nextWaiting(all, "a", 1), "c");
  assert.equal(nextWaiting(all, "c", -1), "a");
  assert.equal(nextWaiting(all, "b", 1), "c");
  assert.equal(nextWaiting(all, "c", 1), null);
});
