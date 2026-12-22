import type { Decision, Insights } from "./api/types.ts";
import type { StreamViewState } from "./stream.ts";

/** An order as the live line needs it. */
export interface Arrival {
  id: string;
  externalId: string;
  at: Date;
  /** Counted as the server counts `risky_rows`. */
  isProblem: boolean;
  /** Zero for an order that is fine. */
  atStake: number;
}

/** The server reads amounts beyond this as this (services/insights.py). */
const MOST_USD = 1e12;

const arrival = (id: string, externalId: string, at: string, status: Decision["execution_status"], usd: number): Arrival => ({
  id,
  externalId,
  // A time without a zone is UTC, as in `utcStamp`.
  at: new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(at) ? at : `${at}Z`),
  isProblem: mayGoWrong(status),
  atStake: mayGoWrong(status) ? Math.max(-MOST_USD, Math.min(usd, MOST_USD)) : 0,
});

/** The server flagged it: its chance of trouble reaches the business's limit. The one meaning of "may go wrong". */
const mayGoWrong = (status: Decision["execution_status"]) => status !== "no_action";

/** A stored order of `Insights`, counted like any other. */
export const fromPoint = (one: Insights["points"][number]): Arrival =>
  arrival(one.decision_id, one.external_row_id, one.created_at, one.status, one.at_stake_usd);

/** How many may go wrong and the money at stake in them. Every screen counts with this. */
export function atRisk(orders: readonly Pick<Arrival, "isProblem" | "atStake">[]) {
  const wrong = orders.filter((order) => order.isProblem);
  return { orders: wrong.length, atStake: wrong.reduce((total, order) => total + order.atStake, 0) };
}

/**
 * Every order of the business, oldest first; null until they are all known, because no total beats a wrong one.
 * `stored` fills in what the live list lacks: everything before the newest 50, and what came in while the connection was down.
 */
export function arrivals(stored: Insights["points"] | null, { complete, decisions }: Pick<StreamViewState, "complete" | "decisions">): Arrival[] | null {
  // A reset deletes every order, so an answer from before it shares none with the live list, and counts for nothing.
  const oldest = decisions.at(-1)?.id;
  const older = stored?.some((order) => order.decision_id === oldest) ? stored : null;
  if (!complete && !older) return null;
  const known = new Map((older ?? []).map((one) => [one.decision_id, fromPoint(one)]));
  for (const one of decisions) known.set(one.id, arrival(one.id, one.external_row_id, one.created_at, one.execution_status, one.value_at_risk_usd));
  return [...known.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
}
