/** What Home says about the stored orders. Money and problems are counted over the same orders as the live line, so the two agree. */
import type { ConnectedApp, Decision, Insights, Policy } from "../api/types.ts";
import { sendFinding, senders } from "../apps/apps.ts";
import { atRisk, fromPoint, type Arrival } from "../arrivals.ts";
import type { FigureTileData } from "../charts.ts";
import { formatAs } from "../format.ts";
import { waits } from "../orders/queue.ts";
import { decidedText, money } from "../orders/waiting.ts";
import { dayTime } from "../when.ts";
import type { Noun } from "./record.ts";

type Point = Insights["points"][number];

const count = (value: number) => formatAs("count", value);
const many = (n: number, noun: Noun) => `${count(n)} ${n === 1 ? noun.one : noun.many}`;
const sum = (numbers: readonly number[]) => numbers.reduce((total, one) => total + one, 0);

const isStarted = (point: Point) => point.status === "auto_executed" || point.status === "approved";

/** `items` cut into at most `most` runs of neighbours, their lengths no more than one apart. */
function runs<T>(items: readonly T[], most: number): T[][] {
  const n = Math.min(most, items.length);
  return Array.from({ length: n }, (_, i) => items.slice(Math.floor((items.length * i) / n), Math.floor((items.length * (i + 1)) / n)));
}

export interface HomeFigure extends FigureTileData {
  /** The page that explains it further. */
  path: string;
}

/**
 * The four totals; each line shows the same measure over at most 24 runs of orders, oldest first.
 * `live` is the live line's list, newer than `points`; null until it is known.
 */
export function homeFigures(points: readonly Point[] | null, noun: Noun, live: readonly Arrival[] | null = null): HomeFigure[] {
  const measured = <T>(all: readonly T[] | null, measure: (some: readonly T[]) => number) => ({
    value: all ? measure(all) : null,
    trend: runs(all ?? [], 24).map(measure),
  });
  const orders = live ?? points?.map(fromPoint) ?? null;
  const over = (measure: (some: readonly Point[]) => number) => measured(points, measure);
  const started = (some: readonly Point[]) => some.filter(isStarted);
  const alone = (points ?? []).filter((point) => point.status === "auto_executed").length;
  return [
    { label: "At stake", format: "usd", path: "/app/orders", ...measured(orders, (some) => atRisk(some).atStake), note: "Could be lost" },
    { label: "May go wrong", format: "count", path: "/app/orders", ...measured(orders, (some) => atRisk(some).orders), note: orders ? `Of ${many(orders.length, noun)}` : undefined },
    { label: "Fixes started", format: "count", path: "/app/record", ...over((some) => started(some).length), note: points ? `${count(alone)} started alone` : undefined },
    { label: "Expected worth of fixes", format: "usd", path: "/app/results", ...over((some) => sum(started(some).map((p) => p.worth_usd ?? 0))), note: "Not money received" },
  ];
}

export interface MoneyGroup {
  problem: string;
  atStake: number;
  parts: { status: Point["status"]; orders: number; atStake: number }[];
}

/** Money at stake by problem, split by what became of the orders. Fine orders have nothing at stake. */
export function moneyGroups(flow: Insights["flow"]): MoneyGroup[] {
  const found = new Map<string, MoneyGroup>();
  for (const link of flow) {
    if (!link.source.startsWith("problem:")) continue;
    const problem = link.source.slice("problem:".length);
    const group = found.get(problem) ?? { problem, atStake: 0, parts: [] };
    group.atStake += link.at_stake_usd;
    group.parts.push({ status: link.target as Point["status"], orders: link.orders, atStake: link.at_stake_usd });
    found.set(problem, group);
  }
  return [...found.values()].sort((a, b) => b.atStake - a.atStake);
}

export function moneyFinding(rows: readonly { name: string; atStake: number }[]): string {
  const total = sum(rows.map((row) => row.atStake));
  if (total <= 0) return "No money has been at stake so far";
  const most = Math.max(...rows.map((row) => row.atStake));
  const top = rows.filter((row) => row.atStake === most);
  if (top.length > 1) return `${count(top.length)} problems put the most at stake, ${formatAs("usd", most)} each`;
  const lead = `“${top[0]!.name}” puts ${formatAs("usd", most)} at stake`;
  if (most === total) return lead;
  return `${lead}, ${most > total - most ? "more than all the rest together" : `of ${formatAs("usd", total)} in all`}`;
}

const DAY = 86_400_000;
const MINUTE = 60_000;
const MOST_DOTS = 120;

/** The newest orders on one strip of time: at most 120, within a day so a time of day is enough, at least five minutes wide. */
export function busyWindow(points: readonly Point[]) {
  const timed = points.map((point) => ({ point, at: Date.parse(point.created_at) })).sort((a, b) => a.at - b.at);
  const last = timed.at(-1)?.at ?? 0;
  const shown = timed.slice(-MOST_DOTS).filter((one) => one.at > last - DAY);
  const from = shown[0]?.at ?? last;
  return { shown, from, to: Math.max(last, from + 5 * MINUTE) };
}

export function busyTimesFinding(times: readonly number[], noun: Noun): string {
  if (!times.length) return `No ${noun.one} has come in yet`;
  const minutes = new Map<number, number>();
  for (const at of times) {
    const minute = Math.floor(at / MINUTE);
    minutes.set(minute, (minutes.get(minute) ?? 0) + 1);
  }
  const most = Math.max(...minutes.values());
  const top = [...minutes].filter(([, n]) => n === most);
  // Minutes of the clock: ten seconds apart can fall in two of them, so no claim about any stretch of 60 seconds.
  if (top.length > 1) return `The busiest minutes brought ${many(most, noun)} each`;
  return `The busiest minute was ${new Date(top[0]![0] * MINUTE).toISOString().slice(11, 16)} UTC, with ${many(most, noun)}`;
}

/** Started without asking, and since the last visit when there was one. */
export const startedAlone = (status: Point["status"], createdAt: string, since: string | null): boolean =>
  status === "auto_executed" && (since === null || Date.parse(createdAt) > Date.parse(since));

export function ownWorkLine(points: readonly Point[], since: string | null): string {
  const alone = points.filter((point) => startedAlone(point.status, point.created_at, since));
  const lead = since === null ? "So far" : `Since you last looked, ${dayTime(since)},`;
  if (!alone.length) return `${lead} it has started no fix on its own.`;
  const worth = formatAs("usd", sum(alone.map((point) => point.worth_usd ?? 0)));
  return `${lead} it started ${count(alone.length)} ${alone.length === 1 ? "fix" : "fixes"} on its own, expected to be worth ${worth}.`;
}

/** No rule or limit starts a fix above this (`auto_start_ceiling_usd` in apps/api/app/core/config.py). */
const CEILING_USD = 500;

interface Seen {
  since: string | null;
  points: readonly Pick<Point, "created_at">[];
  /** The live list, newest first. */
  orders: readonly Pick<Decision, "created_at" | "execution_status" | "decided_by">[];
  noun: Noun;
}

/** Why nothing has started by itself: what happened since the last look, else what the business allows. */
export function whyNotAlone(policy: Pick<Policy, "execution_mode" | "auto_approve_max_cost_usd">, stopped: boolean, { since, points, orders, noun }: Seen): string {
  if (stopped) return "Everything is stopped, so no fix starts by itself.";
  if (policy.execution_mode === "shadow") return "It only watches, so no fix starts by itself.";
  const isNew = (at: string) => since === null || Date.parse(at) > Date.parse(since);
  if (since !== null && !points.some((point) => isNew(point.created_at))) return `No ${noun.one} has come in since then.`;
  // A stop that was since released explains nothing now.
  const held = orders.find((order) => order.execution_status === "awaiting_approval" && isNew(order.created_at) && order.decided_by && order.decided_by.by !== "stop");
  if (held) {
    const why = decidedText(held.decided_by, held.execution_status);
    return `The newest fix ${why.charAt(0).toLowerCase()}${why.slice(1)}.`;
  }
  if (policy.execution_mode === "copilot") return "It asks you first, unless one of your rules starts a fix.";
  return `Fixes above ${money(Math.min(policy.auto_approve_max_cost_usd, CEILING_USD))} wait for you.`;
}

/** Said while no started fix leaves the demo: the practice order book is built in, so it is no connected app. */
export function sendNote(apps: readonly ConnectedApp[]): string | null {
  const isOutside = senders(apps).some((app) => app.app !== "practice_orders" && app.state === "ready");
  return isOutside ? null : `${sendFinding(apps)}.`;
}

export interface WaitingNow {
  /** What waits, the most at stake first; among the newest 100 when `isAll` is false. */
  orders: Decision[];
  total: number;
  isAll: boolean;
}

/**
 * The server's answer brought up to date with the live list, which changes first. Null while neither can say
 * what waits: the answer is not here and the live list is only the newest orders.
 */
export function waitingNow(answer: { decisions: readonly Decision[]; total: number } | null, live: readonly Decision[], complete: boolean): WaitingNow | null {
  if (!answer && !complete) return null;
  // A complete list is every order there is, so it needs no answer and outranks an old one.
  const fetched = complete ? [] : answer!.decisions;
  let total = complete ? 0 : answer!.total;
  const isAll = total <= fetched.length;
  const oldest = fetched.at(-1)?.created_at ?? "";
  const held = new Map(fetched.map((order) => [order.id, order]));
  for (const order of live) {
    if (!waits(order)) {
      if (held.delete(order.id)) total -= 1;
      continue;
    }
    // One the answer lacks came in after it, unless it is older than all it could hold.
    if (!held.has(order.id) && (isAll || order.created_at > oldest)) total += 1;
    held.set(order.id, order);
  }
  const orders = [...held.values()].sort((a, b) => b.value_at_risk_usd - a.value_at_risk_usd);
  return { orders, total: Math.max(total, orders.length), isAll };
}

/** What the top of Home shows. Only `review` has a top order to decide, so only it and `start` wear the amber button. */
export type NeedsState = "loading" | "unknown" | "review" | "clear" | "coming" | "start" | "add";

interface Held {
  /** How many orders are in the live list, and whether that is every order there is. */
  loaded: number;
  complete: boolean;
  waiting: WaitingNow | null;
  /** Asking what waits failed. */
  failed: boolean;
  stream: { running: boolean; total: number } | null;
}

export function needsYou({ loaded, complete, waiting, failed, stream }: Held): NeedsState {
  if (!waiting) return failed ? "unknown" : "loading";
  if (waiting.total) return waiting.orders.length ? "review" : "loading";
  if (loaded) return "clear";
  // None waits, but whether there are orders at all is not known yet.
  if (!complete) return "loading";
  return stream?.running ? "coming" : stream?.total ? "start" : "add";
}
