/** The front page's figures, from what the API gives. */
import type { ArenaRunRecord, Decision } from "./api/types.ts";
import type { LivePoint } from "./liveLine.ts";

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
