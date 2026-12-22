import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { approveDecision, declineDecision, getDecision, listDeliveries, submitFeedback } from "@/lib/api/client";
import type { Decision, StreamState } from "@/lib/api/types";
import { heldOrder } from "@/lib/orders/queue";
import type { StreamSignal } from "@/lib/stream";
import { isOver as isUsedUp, isStopped, watchMove, type Attempt } from "@/lib/watch";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLater } from "./useWorkspaceStream";

const SPEED_MS = 900;

interface Stream {
  decisions: readonly Decision[];
  /** Orders fetched one by one, beyond the list. */
  others: readonly Decision[];
  status: StreamState | null;
  start: (speedMs: number) => Promise<unknown>;
  pause: () => unknown;
  failure: string | null;
  clearFailure: () => void;
}

/** Why the replay broke, as the server said it. The stream's own `error` is wiped by the status that follows. */
export function useReplayFailure() {
  const [failure, setFailure] = useState<string | null>(null);
  const onSignal = useCallback((signal: StreamSignal) => {
    if (signal.type !== "event") return;
    if (signal.event.event === "stream_error") setFailure(signal.event.data.message);
    else if (signal.event.event === "stream_status" && signal.event.data.running) setFailure(null);
  }, []);
  const clearFailure = useCallback(() => setFailure(null), []);
  return { failure, onSignal, clearFailure };
}

/** Starts the replay and says when the answer to that start has come. */
function useStart({ start, clearFailure }: Stream) {
  const [attempt, setAttempt] = useState<Attempt>("none");
  const ask = useStable(() => {
    clearFailure();
    setAttempt("asking");
    void start(SPEED_MS).then(() => setAttempt((now) => (now === "asking" ? "answered" : now)));
  });
  const forget = useCallback(() => setAttempt("none"), []);
  return { attempt, ask, forget };
}

/**
 * The one order a visitor follows. The newest that waits is taken and held, so later orders do not move it away; an
 * asked one is never swapped for another. With none waiting the replay is started, and paused once one waits.
 * It is never reset without a click.
 */
export function useHeldOrder(stream: Stream, asked: string | null, isReady: boolean) {
  const { decisions, others, status, pause, failure, clearFailure } = stream;
  const [held, setHeld] = useState(asked);
  const { attempt, ask, forget } = useStart(stream);
  const order = held ? (decisions.find((one) => one.id === held) ?? others.find((one) => one.id === held) ?? null) : heldOrder(decisions, null);
  const isOver = isUsedUp(status);
  const isRunning = status?.running ?? false;

  useEffect(() => {
    if (!status) return;
    const move = watchMove({ isReady, orderId: order?.id ?? null, heldId: held, isRunning, isOver, attempt });
    if (move === "start") ask();
    if (move === "rearm") forget();
    if (move !== "hold" || !order) return;
    setHeld(order.id);
    if (attempt !== "none") {
      forget();
      void pause();
    }
  }, [status, isReady, order, held, isRunning, isOver, attempt, ask, forget, pause]);

  const follow = (id: string | null) => {
    setHeld(id);
    forget();
  };
  const retry = () => {
    clearFailure();
    forget();
  };
  return { id: held, order, isOver, isStopped: isStopped(attempt, isRunning, failure), follow, retry };
}

/** After a click, lets `count` more orders be decided, then pauses. It also ends when the replay stops by itself. */
export function useNextOrders(stream: Stream, count: number) {
  const { decisions, status, pause, failure } = stream;
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  const [ended, setEnded] = useState<number | null>(null);
  const { attempt, ask } = useStart(stream);
  const since = before ? decisions.filter((order) => !before.has(order.id)) : [];
  // The oldest after the click; once ended, what others let through later is not counted.
  const size = ended ?? Math.min(count, since.length);
  const next = size ? since.slice(-size) : [];
  const isOver = isUsedUp(status);
  const isFull = since.length >= count || isOver;
  const hasStopped = isStopped(attempt, status?.running ?? false, failure);

  useEffect(() => {
    if (!before || ended !== null || !(isFull || hasStopped)) return;
    setEnded(Math.min(count, since.length));
    if (isFull) void pause();
  }, [before, ended, isFull, hasStopped, count, since.length, pause]);

  const run = () => {
    setBefore(new Set(decisions.map((order) => order.id)));
    setEnded(null);
    ask();
  };

  return { next, run, isOver, failure, isRunning: before !== null && ended === null, isAsked: before !== null };
}

/** The step of the path the held order has reached: it walks to the fourth, at once when motion is reduced. */
export function usePathStep(orderId: string | null): number {
  const isStill = useReducedMotion();
  const later = useLater();
  const [at, setAt] = useState({ id: orderId, step: 0 });
  const step = at.id === orderId ? at.step : 0;
  useEffect(() => {
    if (orderId && !isStill && step < 3) later(700, () => setAt({ id: orderId, step: step + 1 }));
  }, [orderId, isStill, step, later]);
  return isStill && orderId ? 3 : step;
}

/** The order the page was opened with, which may be older than those the business brings; it is handed to `keep`. */
export function useAskedOrder(id: string | null, slug: string, keep: (decisions: readonly Decision[]) => void) {
  const load = useLoad(async () => (id ? getDecision(id) : null), id ?? "");
  const found = load.data?.workspace_slug === slug ? load.data : null;
  const [isHandedOver, setIsHandedOver] = useState(false);
  useEffect(() => {
    if (!found) return;
    keep([found]);
    setIsHandedOver(true);
  }, [found, keep]);
  // Once handed over, its absence means it was removed.
  return { isPending: load.loading || (found !== null && !isHandedOver), error: load.error, reload: load.reload };
}

/** What was sent for one order, asked again while a message still waits (a refused one is tried again by the server). */
export function useSent(order: Decision) {
  const load = useLoad(async () => (await listDeliveries(order.workspace_slug)).filter((delivery) => delivery.decision_id === order.id), order.id);
  const later = useLater();
  const { data, reload } = load;
  useEffect(() => {
    if (data?.some((delivery) => delivery.status === "waiting")) later(3000, () => void reload());
  }, [data, later, reload]);
  return load;
}

/** The same function for every render, so a memoised child is left alone. It runs the newest `fn`. */
export function useStable<A extends unknown[]>(fn: (...args: A) => void) {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

/** Approve, decline and teach one order, with no app around it. `teach.data` is the label that was saved. */
export function useDecide(id: string, onAnswered: (order: Decision) => void) {
  const answer = useAction(async (approve: boolean) => {
    const order = await (approve ? approveDecision(id) : declineDecision(id));
    onAnswered(order);
    return order;
  });
  const teach = useAction(async (label: string) => {
    await submitFeedback(id, { corrected_label: label });
    return label;
  });
  return { answer, teach };
}
