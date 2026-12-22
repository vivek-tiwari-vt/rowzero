/** What "how much may it do alone" would have meant for past orders, as `decide` of apps/api reads a limit. */
import type { ExecutionMode, OrderPoint } from "../api/types.ts";
import { formatAs, integer, usd, utcMs } from "../format.ts";
import type { Noun } from "../labels/index.ts";

/** `auto_start_ceiling_usd` of apps/api: no limit starts a fix above it. */
export const CEILING_USD = 500;
const WEEK_MS = 7 * 24 * 3600_000;

export interface FixOrder {
  id: string;
  cost: number;
  worth: number;
  status: OrderPoint["status"];
  at: number;
}

export const fixOrders = (points: readonly OrderPoint[]): FixOrder[] =>
  points.flatMap((p) =>
    p.cost_usd == null || p.status === "no_action" || p.status === "no_viable_action"
      ? []
      : [{ id: p.decision_id, cost: p.cost_usd, worth: p.worth_usd ?? 0, status: p.status, at: utcMs(p.created_at) }],
  );

/** By the limit alone: rules come first in `decide` and are not counted here. */
export function limitFigures(orders: readonly FixOrder[], limit: number) {
  const starting = orders.filter((o) => o.cost <= Math.min(limit, CEILING_USD));
  return {
    orders: orders.length,
    started: starting.length,
    cost: starting.reduce((sum, o) => sum + o.cost, 0),
    worth: starting.reduce((sum, o) => sum + o.worth, 0),
  };
}

export const aNoun = (one: string) => `${/^[aeiou]/i.test(one) ? "an" : "a"} ${one}`;

export function modeSentence(mode: ExecutionMode, limit: number, orders: readonly FixOrder[], noun: Noun): string {
  const figures = limitFigures(orders, limit);
  const all = integer(figures.orders);
  const one = figures.orders === 1;
  if (!figures.orders) return `No ${noun.one} has needed a fix yet, so there is nothing to compare.`;
  if (mode === "shadow") return one ? `The one ${noun.one} with a fix would only have been noted, not started.` : `Of ${all} ${noun.many} with a fix it would have started none, and only noted them.`;
  if (mode === "copilot") return one ? `It would have asked you about the one ${noun.one} with a fix.` : `It would have asked you about all ${all} ${noun.many} with a fix.`;
  return `At ${usd(limit)} it would have started ${integer(figures.started)} of ${all}, costing ${formatAs("usd", figures.cost)}, expected to be worth ${formatAs("usd", figures.worth)} in all.`;
}

/** The highest amount the slider offers: a little over the dearest fix seen, never over the ceiling. */
export function sliderMax(orders: readonly FixOrder[], saved: number): number {
  const most = Math.max(saved, 10, ...orders.map((o) => o.cost));
  return Math.min(CEILING_USD, Math.ceil(most / 10) * 10);
}

interface Policy {
  isStopped: boolean;
  mode: ExecutionMode;
  hasStartRules: boolean;
}

export function titleFor({ isStopped, mode, limit, hasStartRules }: Policy & { limit: number }): string {
  if (isStopped) return "Everything is stopped: nothing starts and nothing is sent.";
  if (mode === "shadow") return "It only watches: it starts nothing by itself.";
  if (mode === "autonomous") return `It starts fixes up to ${usd(Math.min(limit, CEILING_USD))} by itself.`;
  return hasStartRules ? "It asks you before it starts a fix, unless your rule says otherwise." : "It asks you before it starts any fix.";
}

/** The line under the title. Null when it starts nothing by itself; "" while the past orders load, to hold its place. */
export function weekWords({ isStopped, mode, hasStartRules, orders, now, noun }: Policy & { orders: readonly FixOrder[] | null; now: number; noun: Noun }): string | null {
  if (isStopped || mode === "shadow" || (mode !== "autonomous" && !hasStartRules)) return null;
  if (!orders) return "";
  const week = orders.filter((o) => o.at >= now - WEEK_MS);
  if (!week.length) return `No ${noun.one} needed a fix in the last 7 days.`;
  return `In the last 7 days it started ${integer(week.filter((o) => o.status === "auto_executed").length)} of ${integer(week.length)} alone.`;
}

/** The one amber button of the page: an open rule form, else a waiting question, else an unsaved choice. */
export function primaryOf({ isWriting, hasQuestion, isChanged }: { isWriting: boolean; hasQuestion: boolean; isChanged: boolean }): "rule" | "question" | "limit" | null {
  return isWriting ? "rule" : hasQuestion ? "question" : isChanged ? "limit" : null;
}
