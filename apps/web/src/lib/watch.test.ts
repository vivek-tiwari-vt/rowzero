import assert from "node:assert/strict";
import { test } from "node:test";
import { arrowMove, batchSentence, batchWords, isOver, isPlaying, isReady, isStopped, outgoing, sortBatch, STAGE, stageOf, stageReducer, watchMove, watchPhase, type Stage, type StageMove } from "./watch.ts";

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

const run = (stage: Stage, ...moves: StageMove[]) => moves.reduce(stageReducer, stage);
const tick = (from: number): StageMove => ({ type: "tick", from });

test("a waiting order plays to the question and stops there", () => {
  const asked = run(stageOf(true, false), tick(0), tick(1), tick(2), tick(3), { type: "next" });
  assert.equal(asked.at, STAGE.question);
  assert.equal(isPlaying(asked), false);
  assert.equal(stageOf(true, true).at, STAGE.question);
});

test("back and forth: a step opened again stays, and pause holds", () => {
  const back = run(stageOf(true, false), tick(0), tick(1), { type: "back" });
  assert.deepEqual([back.at, back.reached, back.isMoved], [1, 2, true]);
  assert.equal(isPlaying(back), false);
  assert.equal(run(back, tick(1)).at, 1);
  assert.equal(run(back, { type: "next" }).at, 2);
  assert.equal(run(back, { type: "open", step: 4 }).at, 1);
  assert.equal(run(stageOf(true, false), { type: "pause" }, tick(0)).at, 0);
  // A late timer of a step already left.
  assert.equal(run(stageOf(true, false), tick(0), tick(0)).at, 1);
});

test("an order answered by someone else keeps its step and opens the rest", () => {
  const now = run(stageOf(true, true), { type: "waiting", isWaiting: false });
  assert.deepEqual([now.at, now.reached, now.isMoved], [3, 4, false]);
  assert.equal(run(now, { type: "next" }).at, STAGE.learns);
});

test("the visitor's answer goes on to what it learns, then the ending", () => {
  const done = run(stageOf(true, true), { type: "answered" });
  assert.deepEqual([done.at, done.isMoved], [4, true]);
  assert.equal(run(done, { type: "next" }).at, STAGE.ending);
});

test("a reset by someone else never leaves a waiting order past its question", () => {
  const done = run(stageOf(true, true), { type: "answered" }, { type: "waiting", isWaiting: true });
  assert.deepEqual([done.at, done.reached], [3, 3]);
});

test("an answered order opened by its link is told whole, and a stopped replay does not move it", () => {
  const linked = stageOf(false, false);
  assert.deepEqual([linked.at, linked.reached, isPlaying(linked)], [4, 4, false]);
  // The worker being away changes no order: the same waiting state keeps the same stage.
  assert.equal(run(linked, { type: "waiting", isWaiting: false }), linked);
  assert.equal(watchPhase({ ...empty, isStopped: true }), "stopped");
});

test("only a connected app is promised a message", () => {
  assert.equal(outgoing([{ state: "ready" }, ...Array(4).fill({ state: "needs_key" })]), "One message goes out. Four apps are not connected.");
  assert.equal(outgoing([{ state: "off" }]), "No message goes out. One app is switched off.");
});

test("arrows turn the story only when nothing else used them", () => {
  const press = { key: "ArrowLeft", defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
  assert.equal(arrowMove(press, false), "back");
  assert.equal(arrowMove({ ...press, key: "ArrowRight" }, false), "next");
  assert.equal(arrowMove(press, true), null);
  for (const held of ["defaultPrevented", "altKey", "ctrlKey", "metaKey", "shiftKey"] as const) assert.equal(arrowMove({ ...press, [held]: true }, false), null);
});

test("focus on a button the question takes away moves to its heading", () => {
  const held = (from: number): StageMove => ({ type: "tick", from, isHolding: true });
  assert.equal(run(stageOf(true, false), held(0)).isMoved, false);
  assert.equal(run(stageOf(true, false), tick(0), tick(1), held(2)).isMoved, true);
  assert.equal(run(stageOf(true, false), tick(0), tick(1), tick(2)).isMoved, false);
});

test("every checked order lands in one pile", () => {
  const statuses = ["no_action", "auto_executed", "awaiting_approval", "no_viable_action", "shadow_logged", "approved", "declined"] as const;
  const piles = sortBatch(statuses.map((execution_status) => ({ execution_status })));
  assert.equal(Object.values(piles).flat().length, statuses.length);
  assert.deepEqual(
    Object.fromEntries(Object.entries(piles).map(([pile, orders]) => [pile, orders.map((order) => order.execution_status)])),
    { fine: ["no_action"], alone: ["auto_executed"], waiting: ["awaiting_approval"], answered: ["approved", "declined"], other: ["no_viable_action", "shadow_logged"] },
  );
});
