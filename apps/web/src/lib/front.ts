/** The front page's figures, from what the API gives. */
import type { ArenaRunRecord, Decision, Insights, Part, WorkflowRun } from "./api/types.ts";
import { usd } from "./format.ts";
import { splitAtLimit } from "./layout/limit.ts";
import type { LivePoint } from "./liveLine.ts";
import { waits } from "./orders/queue.ts";

/** Money at stake added up order by order, oldest first. `decisions` are newest first, as the stream holds them. */
export function stakePoints(decisions: readonly Decision[], name: (order: Decision) => string): LivePoint[] {
  let total = 0;
  return decisions
    .toReversed()
    .map((order) => {
      if (order.execution_status !== "no_action") total += order.value_at_risk_usd;
      return { id: order.id, label: name(order), at: order.created_at.slice(11, 19), total };
    });
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function stakeFinding(total: string, orders: number): string {
  if (!orders) return "No order has come in yet";
  return `${total} was at stake on the latest ${orders === 1 ? "order" : count(orders, "order")}`;
}

export interface ProofCell {
  slug: string;
  anchors: number;
  rowzero: number;
  xgboost: number;
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * RowZero against XGBoost over the stored test runs: the newest run of each business at each number of examples in
 * which both finished. `behind` holds the cases where XGBoost was level or ahead.
 */
export function proofFigures(runsBySlug: Readonly<Record<string, readonly ArenaRunRecord[]>>) {
  const cells: (ProofCell & { ms: [number, number] | null; ece: [number, number] | null })[] = [];
  for (const [slug, runs] of Object.entries(runsBySlug)) {
    const seen = new Set<number>();
    // Newest first, as the API lists them.
    for (const run of runs) {
      const ours = run.lanes.find((lane) => lane.lane === "rowzero_gpu");
      const theirs = run.lanes.find((lane) => lane.lane === "cold_start_xgboost");
      if (seen.has(run.anchor_count) || ours?.macro_f1 == null || theirs?.macro_f1 == null) continue;
      seen.add(run.anchor_count);
      const pair = (a: number | null | undefined, b: number | null | undefined): [number, number] | null => (a == null || b == null ? null : [a, b]);
      cells.push({ slug, anchors: run.anchor_count, rowzero: ours.macro_f1 * 100, xgboost: theirs.macro_f1 * 100, ms: pair(ours.p95_latency_ms, theirs.p95_latency_ms), ece: pair(ours.ece, theirs.ece) });
    }
  }
  const curve = [...new Set(cells.map((cell) => cell.anchors))]
    .sort((a, b) => a - b)
    .map((anchors) => {
      const at = cells.filter((cell) => cell.anchors === anchors);
      return { anchors, businesses: at.length, rowzero: mean(at.map((cell) => cell.rowzero)), xgboost: mean(at.map((cell) => cell.xgboost)) };
    });
  const timed = cells.flatMap((cell) => (cell.ms ? [cell.ms] : []));
  const honest = cells.flatMap((cell) => (cell.ece ? [cell.ece] : []));
  return {
    curve,
    compared: cells.length,
    behind: cells.filter((cell) => cell.xgboost >= cell.rowzero).map(({ slug, anchors, rowzero, xgboost }) => ({ slug, anchors, rowzero, xgboost })),
    speed: timed.length ? { rowzeroMs: mean(timed.map((pair) => pair[0])), xgboostMs: mean(timed.map((pair) => pair[1])) } : null,
    lessHonest: honest.length ? { worse: honest.filter(([ours, theirs]) => ours > theirs).length, of: honest.length } : null,
  };
}

export function proofFinding({ compared, behind }: ReturnType<typeof proofFigures>): string {
  if (!compared) return "No comparison has been run yet";
  const ahead = compared - behind.length;
  return `RowZero scored higher than XGBoost in ${ahead} of ${count(compared, "comparison")}`;
}

/** How many of a business's orders may go wrong, and the money on them. */
export function mayGoWrong(insights: Pick<Insights, "orders" | "problems">) {
  const wrong = insights.problems.filter((row) => row.problem !== "fine");
  return { orders: insights.orders, wrong: wrong.reduce((sum, row) => sum + row.orders, 0), atStake: wrong.reduce((sum, row) => sum + row.at_stake_usd, 0) };
}

const lowerFirst = (name: string) => (/^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

/** A title any problem's name fits into. */
export const stakeLead = (problem: string): string => `Most money at stake: ${lowerFirst(problem)}`;

export function limitFinding(dots: Parameters<typeof splitAtLimit>[0], limit: number): string {
  if (!dots.length) return "No fix has been priced yet";
  return `${splitAtLimit(dots, limit).alone.count} of ${count(dots.length, "fix", "fixes")} would start alone at up to ${usd(limit)}`;
}

/** The station an order rests on: one that waits for a yes has not passed "You approve". */
export const lastStation = (order: Pick<Decision, "execution_status">): number => (waits(order) ? 3 : 4);

/** The front page's walk: one order up to its `last` station, then the next of `orders` from the first. */
export function nextHero({ order, station }: { order: number; station: number }, orders: number, last: number) {
  return station < last ? { order, station: station + 1 } : { order: (order + 1) % Math.max(1, orders), station: 0 };
}

export interface Contest {
  finding: string;
  rows: { id: string; label: string; value: number; low: number; high: number; isLive: boolean; color: "series-1" | "series-none" }[];
  at: string;
}

const facts = (run: WorkflowRun, step: string) => run.steps.find((one) => one.name === step)?.facts ?? {};

/** The newest "make a better model" run that sat its final exam, as new against what answered before; null when none did. */
export function contestOf(runs: readonly WorkflowRun[]): Contest | null {
  for (const run of [...runs].sort((a, b) => b.started_at.localeCompare(a.started_at))) {
    if (run.kind !== "improve_models") continue;
    const results = facts(run, "final_exam").results as { job: string; new: number | null; live: number | null }[] | undefined;
    const result = results?.find((one) => one.job === "problem");
    if (!result || typeof result.new !== "number") continue;
    const isLive = ((facts(run, "go_live").live as { job: string }[] | undefined) ?? []).some((one) => one.job === "problem") && run.status === "done";
    const [now, before] = [Math.round(result.new), typeof result.live === "number" ? Math.round(result.live) : null];
    const fate = isLive ? "and was put to use" : run.status === "needs_you" ? "and waits for a yes" : run.status === "running" ? "and is still being tried" : "and was not put to use";
    const finding =
      before === null
        ? `The new model scored ${now} out of 100 ${fate}`
        : now > before
          ? `The new model beat the one before, ${now} to ${before}, ${fate}`
          : now < before
            ? `The new model lost, ${now} to ${before}, ${fate}`
            : `The new model tied at ${now}, ${fate}`;
    const row = (id: string, label: string, value: number, live: boolean, color: Contest["rows"][number]["color"]) => ({ id, label, value, low: value, high: value, isLive: live, color });
    return {
      finding,
      rows: [row("new", "New model", result.new, isLive, "series-1"), ...(typeof result.live === "number" ? [row("before", "Model before", result.live, !isLive, "series-none")] : [])],
      at: run.started_at,
    };
  }
  return null;
}

const HOUR = 3_600_000;

/**
 * Every part over the same 24 hourly bars ending at `now`, spaced as the API spaces them. An hour with no check has no
 * samples, so it is drawn hollow; so is every hour of a part that is not connected, which is not the same as down.
 */
export function dayParts(parts: readonly Part[], now: number): Part[] {
  const known = parts.flatMap((part) => part.uptime)[0];
  const phase = known ? Date.parse(known.at) % HOUR : 0;
  // Five minutes of slack for a clock that runs behind the server's.
  const first = Math.floor((now + 300_000 - phase) / HOUR) * HOUR + phase - 24 * HOUR;
  return parts.map((part) => {
    const bars = new Map(part.uptime.map((bar) => [Math.round((Date.parse(bar.at) - first) / HOUR), bar]));
    return {
      ...part,
      uptime: Array.from({ length: 24 }, (_, index) => {
        const bar = part.state === "not_connected" ? undefined : bars.get(index);
        return { at: new Date(first + index * HOUR).toISOString(), latency_ms: null, samples: bar?.samples ?? 0, running: bar?.running ?? 0 };
      }),
    };
  });
}

/** The title speaks of what is connected: a part that only lacks a key is no fault. */
export function statusFinding(rows: readonly { label: string; tone: string }[]): string {
  const connected = rows.filter((row) => row.tone !== "neutral");
  const down = connected.filter((row) => row.tone === "critical");
  const slow = connected.filter((row) => row.tone === "warn");
  if (!rows.length) return "No part has been checked yet";
  if (!connected.length) return "No part is connected";
  if (down.length) return `${down[0]!.label} is not running${down.length > 1 ? `, and ${down.length - 1} more` : ""}`;
  if (slow.length) return `${slow[0]!.label} is answering slowly`;
  return "Everything that is connected is running";
}

/** What a part would do once it has its key. */
export const PART_WOULD: Record<Part["part"], string> = {
  api: "It would take orders and answer the app.",
  database: "It would keep orders, answers and examples.",
  model: "It would check each order.",
  ai: "It would write explanations and screens, and read photos of tables.",
  apps: "It would send an approved fix to your apps.",
  storage: "It would keep what the model learned, so a restart loses nothing.",
};
