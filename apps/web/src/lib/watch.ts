/** What "Watch it work" does next and says, kept apart from React so it can be tested. */
import type { Decision, Message, StreamState } from "./api/types.ts";

/** The start this page sent: none, on its way, or answered (accepted or refused). */
export type Attempt = "none" | "asking" | "answered";

export const isOver = (stream: StreamState | null): boolean => stream !== null && stream.total > 0 && stream.position >= stream.total;

/**
 * The stored orders reach the stream one render after the business does, and starting before that would be needless.
 * After a reset (position 0) there are none to wait for. `stored` is null until the business is loaded.
 */
export const isReady = (stored: number | null, onScreen: number, position: number | undefined): boolean =>
  stored !== null && (stored === 0 || onScreen > 0 || position === 0);

/** A start that left nothing running was refused, broke, or was paused by someone else. */
export const isStopped = (attempt: Attempt, isRunning: boolean, failure: string | null): boolean =>
  failure !== null || (attempt === "answered" && !isRunning);

interface Watch {
  isReady: boolean;
  /** The order on screen, if any. */
  orderId: string | null;
  /** The order asked for or held, found or not. */
  heldId: string | null;
  isRunning: boolean;
  isOver: boolean;
  attempt: Attempt;
}

/**
 * "hold": keep this order, and pause what this page started. "start": run the replay until one waits. "rearm": the
 * replay is used up, so a later reset may start it again. An asked order that is not there never starts anything.
 */
export function watchMove({ isReady, orderId, heldId, isRunning, isOver, attempt }: Watch): "hold" | "start" | "rearm" | null {
  if (!isReady) return null;
  if (orderId) return orderId !== heldId || attempt !== "none" ? "hold" : null;
  if (heldId) return null;
  if (isOver) return attempt === "none" ? null : "rearm";
  return !isRunning && attempt === "none" ? "start" : null;
}

interface Page {
  hasOrder: boolean;
  /** The order asked for or held, found or not. */
  heldId: string | null;
  /** The held order is the asked one and has not reached the stream yet. */
  isLooking: boolean;
  /** The held order is the asked one and asking for it failed in a way that may pass. */
  hasAskFailed: boolean;
  /** The business, its stored orders and the replay's position are all here. */
  isLoaded: boolean;
  isOver: boolean;
  isStopped: boolean;
}

/** What stands on "Watch it work". Nothing is called used up, stopped or gone before everything has arrived. */
export function watchPhase(page: Page): "order" | "askFailed" | "looking" | "loading" | "gone" | "over" | "stopped" | "waiting" {
  if (page.hasOrder) return "order";
  if (page.hasAskFailed) return "askFailed";
  if (page.isLooking) return "looking";
  if (!page.isLoaded) return "loading";
  if (page.heldId) return "gone";
  if (page.isOver) return "over";
  return page.isStopped ? "stopped" : "waiting";
}

/** What became of the orders checked without the visitor; kinds with none are left out. */
export function batchSentence(orders: readonly Pick<Decision, "execution_status">[], count: number): string {
  const kinds: [string, Decision["execution_status"][]][] = [
    ["started alone", ["auto_executed"]],
    ["waiting for you", ["awaiting_approval"]],
    ["answered", ["approved", "declined"]],
    ["fine", ["no_action"]],
    ["with no fix started", ["no_viable_action", "shadow_logged"]],
  ];
  const parts = kinds.flatMap(([words, statuses]) => {
    const found = orders.filter((order) => statuses.includes(order.execution_status)).length;
    return found ? [`${found} ${words}`] : [];
  });
  return `${orders.length} of ${count} checked${parts.length ? `: ${parts.join(", ")}` : ""}.`;
}

/** Only a business that acts alone may be promised that it will. */
export function batchWords(mode: "shadow" | "copilot" | "autonomous", count: number) {
  if (mode === "autonomous") return { title: "Now without you", line: "It starts what your limits allow and keeps the rest for you.", button: `Let it handle the next ${count} alone` };
  const line = mode === "shadow" ? "This shop is set to only watch, so nothing starts." : "This shop is set to ask first, so expect fixes to wait for you.";
  return { title: `The next ${count}`, line, button: `Check the next ${count}` };
}

/** The one stage: steps 0 to 4 of an order, then 5, the ending. 3 is the question. */
export const STAGE = { arrives: 0, checked: 1, priced: 2, question: 3, learns: 4, ending: 5 } as const;

export interface Stage {
  /** The step on screen. */
  at: number;
  /** The furthest step of the path that can be opened again. */
  reached: number;
  isWaiting: boolean;
  isPaused: boolean;
  /** The visitor moved, so the focus may follow. */
  isMoved: boolean;
}

export type StageMove =
  /** `isHolding`: the focus is on a button this step takes away. */
  | { type: "tick"; from: number; isHolding?: boolean }
  | { type: "next" | "back" | "pause" | "answered" }
  | { type: "open"; step: number }
  | { type: "waiting"; isWaiting: boolean };

/** A waiting order plays from the start, or stands at the question when motion is reduced; an answered one is told whole. */
export function stageOf(isWaiting: boolean, isStill: boolean): Stage {
  const at = isWaiting ? (isStill ? STAGE.question : STAGE.arrives) : STAGE.learns;
  return { at, reached: at, isWaiting, isPaused: false, isMoved: false };
}

/** Whether the step moves on by itself: never past the question, and never from a step opened again. */
export const isPlaying = (stage: Stage): boolean => !stage.isPaused && stage.at === stage.reached && stage.at < STAGE.question;

const to = (stage: Stage, at: number): Stage => ({ ...stage, at, reached: Math.max(stage.reached, Math.min(at, STAGE.learns)), isMoved: true });

export function stageReducer(stage: Stage, move: StageMove): Stage {
  switch (move.type) {
    case "tick":
      // A timer set for a step that was since left does nothing.
      if (move.from !== stage.at || !isPlaying(stage)) return stage;
      // The question removes Pause and Next; the focus they held goes to its heading, not to the top of the page.
      return { ...stage, at: stage.at + 1, reached: stage.at + 1, isMoved: move.isHolding === true && stage.at + 1 === STAGE.question };
    case "next":
      // A waiting order stops at the question until it is answered.
      return stage.at >= (stage.isWaiting ? STAGE.question : STAGE.ending) ? stage : to(stage, stage.at + 1);
    case "back":
      return stage.at === 0 ? stage : to(stage, stage.at - 1);
    case "open":
      return move.step < 0 || move.step > stage.reached ? stage : to(stage, move.step);
    case "pause":
      return { ...stage, isPaused: !stage.isPaused };
    case "answered":
      return to({ ...stage, isWaiting: false }, STAGE.learns);
    case "waiting":
      if (move.isWaiting === stage.isWaiting) return stage;
      // Answered by someone else: the step stays, and the way on opens.
      if (!move.isWaiting) return { ...stage, isWaiting: false, reached: STAGE.learns, isMoved: false };
      return { ...stage, isWaiting: true, at: Math.min(stage.at, STAGE.question), reached: Math.min(stage.reached, STAGE.question), isMoved: false };
  }
}

interface Press {
  key: string;
  defaultPrevented: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** Which way an arrow key turns the story. Not one a chart has used, nor the browser's, nor one typed in a field or dialog. */
export function arrowMove(press: Press, isElsewhere: boolean): "back" | "next" | null {
  if (isElsewhere || press.defaultPrevented || press.altKey || press.ctrlKey || press.metaKey || press.shiftKey) return null;
  return press.key === "ArrowLeft" ? "back" : press.key === "ArrowRight" ? "next" : null;
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const said = (n: number) => NUMBERS[n] ?? String(n);

/** "One message goes out. Four apps are not connected." before a yes; only a `ready` app is promised anything. */
export function outgoing(messages: readonly Pick<Message, "state">[]): string {
  const ready = messages.filter((message) => message.state === "ready").length;
  const off = messages.filter((message) => message.state === "off").length;
  const unconnected = messages.length - ready - off;
  const apps = (n: number, what: string) => (n ? ` ${said(n)} ${n === 1 ? "app is" : "apps are"} ${what}.` : "");
  const out = ready ? `${said(ready)} ${ready === 1 ? "message goes" : "messages go"} out.` : "No message goes out.";
  return `${out}${apps(unconnected, "not connected")}${apps(off, "switched off")}`;
}

/** The orders checked without the visitor, by what became of each; "other" holds those where no fix was started. */
export function sortBatch<T extends Pick<Decision, "execution_status">>(orders: readonly T[]) {
  const of = (...statuses: Decision["execution_status"][]) => orders.filter((order) => statuses.includes(order.execution_status));
  return {
    fine: of("no_action"),
    alone: of("auto_executed"),
    waiting: of("awaiting_approval"),
    answered: of("approved", "declined"),
    other: of("no_viable_action", "shadow_logged"),
  };
}
