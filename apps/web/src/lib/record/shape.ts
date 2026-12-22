import { PART_NAMES } from "../activity.ts";
import type { Observability, Part } from "../api/types.ts";
import type { HeatRow, UptimeRow } from "../charts.ts";
import { formatAs } from "../format.ts";
import { rowName, wordsFor } from "../labels/index.ts";
import { utcTime } from "../layout/lanes.ts";
import { STEP_WORDS } from "../orders/waiting.ts";

const PART_STATE = {
  running: { state: "Running", tone: "safe" },
  slow: { state: "Slow", tone: "warn" },
  down: { state: "Not running", tone: "critical" },
  not_connected: { state: "Not connected", tone: "neutral" },
} as const;

/** `passed` weighs every check alike, so an hour with one check does not count as much as an hour with sixty. */
export const uptimeRows = (parts: readonly Part[]): (UptimeRow & { passed: number | null })[] =>
  parts.map((part) => {
    const samples = part.uptime.reduce((sum, bar) => sum + bar.samples, 0);
    return {
      id: part.part,
      label: PART_NAMES[part.part] ?? part.part,
      ...PART_STATE[part.state],
      bars: part.uptime.map((bar) => ({ at: bar.at, share: bar.samples ? bar.running / bar.samples : null })),
      passed: samples ? part.uptime.reduce((sum, bar) => sum + bar.running, 0) / samples : null,
    };
  });

/** The API's bands of how long one order took, from `BANDS_MS` of apps/api/app/services/observability.py. */
export const BANDS = [
  { from: 0, label: "Under 100 ms" },
  { from: 100, label: "100 to 200 ms" },
  { from: 200, label: "200 to 400 ms" },
  { from: 400, label: "400 to 800 ms" },
  { from: 800, label: "800 ms to 1.6 s" },
  { from: 1600, label: "Over 1.6 s" },
] as const;

export const speedBins = (speed: Observability["speed"]) =>
  BANDS.map((band) => ({ label: band.label, value: speed.filter((cell) => cell.from_ms === band.from).reduce((sum, cell) => sum + cell.orders, 0) }));

/** "14:30", with the day when the window holds more than one of each clock time. */
export function bucketLabel(at: string, hours: number): string {
  const time = utcTime(Date.parse(at));
  if (hours <= 24) return time;
  const day = new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day} ${time}`;
}

/** Speed bands by time, slowest on top. A cell the API leaves out had no orders: a real zero. */
export function speedGrid({ buckets, speed, hours }: Pick<Observability, "buckets" | "speed" | "hours">): { columns: string[]; rows: HeatRow[] } {
  const counted = new Map(speed.map((cell) => [`${Date.parse(cell.at)} ${cell.from_ms}`, cell.orders]));
  return {
    columns: buckets.map((bucket) => bucketLabel(bucket.at, hours)),
    rows: [...BANDS].reverse().map((band) => ({
      id: String(band.from),
      label: band.label,
      cells: buckets.map((bucket) => ({ value: counted.get(`${Date.parse(bucket.at)} ${band.from}`) ?? 0 })),
    })),
  };
}

/** Steps that hold other steps, and whole requests: ranking them beside their own parts would count time twice. */
const WHOLES: ReadonlySet<string> = new Set(["check_order", "ask_model", "investigate", "benchmark", "workflow", "api_request"]);

/** The slowest single steps, by the slow end. */
export const slowSteps = (steps: Observability["steps"], most = 6) =>
  steps
    .filter((step) => !WHOLES.has(step.name))
    .sort((a, b) => b.p95_ms - a.p95_ms)
    .slice(0, most)
    .map((step) => ({ id: `${step.name} ${step.part}`, label: STEP_WORDS[step.name] ?? step.name, value: step.p95_ms, note: `Usually ${formatAs("ms", step.p50_ms)}, run ${formatAs("count", step.runs)} times` }));

/** "Order 12" in its business's words. */
export const orderName = (run: { external_row_id?: string | null; workspace_slug?: string | null }): string | null =>
  run.external_row_id ? rowName(wordsFor(run.workspace_slug ?? ""), run.external_row_id) : null;

export const slowRuns = (runs: Observability["slowest"], hours: number, most = 6) =>
  runs.slice(0, most).map((run) => ({
    id: run.trace_id,
    label: `${orderName(run) ?? STEP_WORDS[run.name] ?? run.name} at ${bucketLabel(run.started_at, hours)}`,
    value: run.duration_ms,
    note: run.errors ? "It had an error" : undefined,
  }));

export const failedSteps = (steps: Observability["steps"]) =>
  steps.filter((step) => step.errors > 0).map((step) => ({ id: `${step.name} ${step.part}`, label: STEP_WORDS[step.name] ?? step.name, errors: step.errors, runs: step.runs }));

const ROLE: Record<string, string> = { fast: "The quick one", reasoning: "The careful one" };

/** A word is about four thirds of a token. */
const words = (tokens: number) => Math.round((tokens * 0.75) / 10) * 10;

/** One row per job the language models do. Cost is null as soon as one of its models has no price set. */
export function aiRows(ai: Observability["ai"]) {
  return [...new Set(ai.map((use) => use.role))].map((role) => {
    const mine = ai.filter((use) => use.role === role);
    const sum = (read: (use: (typeof mine)[number]) => number) => mine.reduce((total, use) => total + read(use), 0);
    return {
      id: role,
      label: ROLE[role] ?? "Another",
      calls: sum((use) => use.calls),
      errors: sum((use) => use.errors),
      words: words(sum((use) => use.prompt_tokens + use.completion_tokens)),
      cost: mine.every((use) => use.cost_usd !== null && use.cost_usd !== undefined) ? sum((use) => use.cost_usd ?? 0) : null,
    };
  });
}

/** Small costs keep four decimals, so a real cost never reads "$0". */
export function costText(cost: number | null): string {
  if (cost === null) return "no price set";
  if (cost > 0 && cost < 0.0001) return "under $0.0001";
  return cost > 0 && cost < 0.01 ? `$${cost.toFixed(4)}` : formatAs("usd", cost);
}
