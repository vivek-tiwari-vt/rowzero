import assert from "node:assert/strict";
import { test } from "node:test";
import { batchSentence, batchWords, isOver, isReady, isStopped, watchMove, watchPhase } from "./watch.ts";

const idle = { isReady: true, orderId: null, heldId: null, isRunning: false, isOver: false, attempt: "none" as const };

test("a reset with stored orders is ready and starts the replay again", () => {
  // The business still holds the orders read at page load; the reset emptied the stream.
  assert.equal(isReady(50, 0, 0), true);
  assert.equal(isReady(50, 0, 12), false);
  assert.equal(isReady(null, 0, 0), false);
  assert.equal(watchMove(idle), "start");
});

test("a replay that ran out with nothing waiting is armed again, so a reset by anyone starts it", () => {
  assert.equal(watchMove({ ...idle, isOver: true, attempt: "answered" }), "rearm");
  assert.equal(watchMove({ ...idle, isOver: true }), null);
  assert.equal(isOver({ running: false, position: 80, total: 80, speed_ms: 900 }), true);
  assert.equal(isOver({ running: false, position: 0, total: 80, speed_ms: 900 }), false);
});

test("an order is held, and an asked one that is not there starts nothing", () => {
  assert.equal(watchMove({ ...idle, orderId: "a" }), "hold");
  assert.equal(watchMove({ ...idle, orderId: "a", heldId: "a", attempt: "asking" }), "hold");
  assert.equal(watchMove({ ...idle, orderId: "a", heldId: "a" }), null);
  assert.equal(watchMove({ ...idle, heldId: "old" }), null);
});

test("one start is sent, and a stopped replay is told apart from one still being asked", () => {
  assert.equal(watchMove({ ...idle, attempt: "answered" }), null);
  assert.equal(isStopped("asking", false, null), false);
  assert.equal(isStopped("answered", true, null), false);
  assert.equal(isStopped("answered", false, null), true);
  assert.equal(isStopped("answered", true, "The model worker is not reachable."), true);
});

test("the next orders are counted by what became of each", () => {
  const orders = (["approved", "awaiting_approval", "no_action", "no_action"] as const).map((execution_status) => ({ execution_status }));
  assert.equal(batchSentence(orders, 20), "4 of 20 checked: 1 waiting for you, 1 answered, 2 fine.");
  assert.equal(batchSentence([], 20), "0 of 20 checked.");
});

test("only a business that acts alone is promised that it will", () => {
  assert.match(batchWords("autonomous", 20).button, /alone/);
  for (const mode of ["copilot", "shadow"] as const) assert.doesNotMatch(batchWords(mode, 20).button, /alone/);
});

const empty = { hasOrder: false, heldId: null, isLooking: false, hasAskFailed: false, isLoaded: true, isOver: false, isStopped: false };

test("an asked order that a reset removes is gone for good, not loading again when the replay moves on", () => {
  assert.equal(watchPhase({ ...empty, heldId: "x", isLooking: true }), "looking");
  assert.equal(watchPhase({ ...empty, heldId: "x" }), "gone");
});

test("a used-up replay offers nothing to clear while the business or the asked order is still on its way", () => {
  assert.equal(watchPhase({ ...empty, isLoaded: false, isOver: true }), "loading");
  assert.equal(watchPhase({ ...empty, heldId: "x", isLooking: true, isOver: true }), "looking");
  assert.equal(watchPhase({ ...empty, isOver: true }), "over");
});
