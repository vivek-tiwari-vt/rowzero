/** What "Watch it work" does next and says, kept apart from React so it can be tested. */
import type { Decision, StreamState } from "./api/types.ts";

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
