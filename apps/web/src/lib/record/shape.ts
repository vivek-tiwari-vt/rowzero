import { PART_NAMES } from "../activity.ts";
import type { Observability, Part } from "../api/types.ts";
import type { HeatRow, UptimeRow } from "../charts.ts";
import { formatAs } from "../format.ts";
import { stepTime } from "../layout/timeline.ts";
import { KIND_WORDS } from "../workflows/run.ts";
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
    const isOff = part.state === "not_connected";
    const samples = part.uptime.reduce((sum, bar) => sum + bar.samples, 0);
    return {
      id: part.part,
      label: PART_NAMES[part.part] ?? part.part,
      ...PART_STATE[part.state],
      // An hour of a part that is simply not connected is hollow: red would say it broke.
      bars: part.uptime.map((bar) => ({ at: bar.at, share: bar.samples && (bar.running || !isOff) ? bar.running / bar.samples : null })),
      passed: samples && !isOff ? part.uptime.reduce((sum, bar) => sum + bar.running, 0) / samples : null,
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

const span = (value: number) => (value >= 1000 ? `${value / 1000} s` : `${value} ms`);

/** "Under 5 ms", "200 to 400 ms", "800 ms to 2 s", "Over 2 s". */
function rangeName(from: number, to: number | null): string {
  if (to === null) return `Over ${span(from)}`;
  if (!from) return `Under ${span(to)}`;
  return from < 1000 && to < 1000 ? `${from} to ${span(to)}` : `${span(from)} to ${span(to)}`;
}

/** "How many orders took how long": the API's own bins, from the first to the last that holds an order. */
export const speedBins = (bins: Observability["speed_bins"]) => bins.map((bin) => ({ label: rangeName(bin.from_ms, bin.to_ms), value: bin.orders }));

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

/** The single steps of checking one order. Whole runs and steps of other jobs would say nothing about orders. */
const ORDER_STEPS: ReadonlySet<string> = new Set(["hide_details", "load_rules", "model_compute", "price_fixes", "check_limits", "save", "send_to_app"]);

/** One unit for the whole list, so its figures can be compared. */
const inOneUnit = <T extends { value: number }>(rows: T[]) => {
  const longest = Math.max(0, ...rows.map((row) => row.value));
  return rows.map((row) => ({ ...row, figure: stepTime(row.value, longest) }));
};

/** The slowest steps of checking an order, by the slow end. */
export const slowSteps = (steps: Observability["steps"], most = 6) =>
  inOneUnit(steps
    .filter((step) => ORDER_STEPS.has(step.name))
    .sort((a, b) => b.p95_ms - a.p95_ms)
    .slice(0, most)
    .map((step) => ({ id: `${step.name} ${step.part}`, label: STEP_WORDS[step.name] ?? step.name, value: step.p95_ms, note: `Usually ${formatAs("ms", step.p50_ms)}, run ${formatAs("count", step.runs)} times` })));

/** "Order 12" in its business's words. */
export const orderName = (run: { external_row_id?: string | null; workspace_slug?: string | null }): string | null =>
  run.external_row_id ? rowName(wordsFor(run.workspace_slug ?? ""), run.external_row_id) : null;

/** A run with its business's kind, which a private copy's slug does not tell, so `orderName` has the right words. */
export const inKind = <T extends { workspace_slug?: string | null }>(run: T, businesses: readonly { slug: string; industry_template: string | null }[]): T => ({
  ...run,
  workspace_slug: businesses.find((one) => one.slug === run.workspace_slug)?.industry_template ?? run.workspace_slug,
});

/** What a request asked for, by its route below the API's prefix. A route with no words here is not listed. */
const REQUEST_WORDS: Record<string, string> = {
  "GET /workspaces": "Loading the businesses",
  "POST /workspaces": "Setting up a business",
  "GET /workspaces/{slug}": "Opening a business",
  "GET /workspaces/{slug}/decisions": "Loading the orders",
  "GET /workspaces/{slug}/insights": "Loading the figures of Results",
  "GET /workspaces/{slug}/query/{tool}": "Answering a question about the data",
  "GET /workspaces/{slug}/apps": "Loading Connected apps",
  "GET /workspaces/{slug}/data": "Loading the data",
  "GET /workspaces/{slug}/models": "Loading the Model workshop",
  "POST /workspaces/{slug}/why": "Working out why",
  "POST /workspaces/{slug}/score": "Scoring orders sent in",
  "POST /workspaces/{slug}/what-if": "Trying a changed value",
  "POST /workspaces/{slug}/ingest": "Reading an uploaded table",
  "PUT /workspaces/{slug}/policy": "Saving the rules",
  "POST /workspaces/{slug}/arena/run": "Comparing with other tools",
  "POST /workspaces/{slug}/models/live": "Making a model live",
  "POST /workspaces/{slug}/restore": "Restoring the demo",
  "POST /decisions/{decision_id}/approve": "Approving a fix",
  "POST /decisions/{decision_id}/feedback": "Learning from a correction",
  "POST /decisions/{decision_id}/forensics": "Looking into an order",
  "POST /decisions/{decision_id}/lookup": "Looking for official pages",
  "GET /decisions/{decision_id}/messages": "Writing the messages for an order",
  "GET /activity": "Loading the log",
  "GET /observability": "Loading Behind the scenes",
  "GET /parts": "Checking every part",
  "POST /auth/sign-in": "Signing in",
  "POST /auth/sign-up": "Creating an account",
};

type Run = Pick<Observability["slowest"][number], "name" | "route" | "method" | "workflow" | "external_row_id" | "workspace_slug">;

/** The words for a whole job or an answered request. */
export function requestName({ method, route, workflow }: Partial<Pick<Run, "method" | "route" | "workflow">>): string | undefined {
  if (typeof workflow === "string") return Object.hasOwn(KIND_WORDS, workflow) ? KIND_WORDS[workflow as keyof typeof KIND_WORDS].name : undefined;
  return typeof route === "string" ? REQUEST_WORDS[`${method} ${route.replace(/^\/api\/v1/, "")}`] : undefined;
}

/** A run by what it did; undefined for a request or a job there are no words for. */
export const runName = (run: Run): string | undefined => (run.name === "api_request" || run.name === "workflow" ? requestName(run) : (orderName(run) ?? STEP_WORDS[run.name]));

/** The longest runs, named by what they did. */
export const slowRuns = (runs: Observability["slowest"], hours: number, most = 6) =>
  inOneUnit(runs
    .flatMap((run) => {
      const name = runName(run);
      return name
        ? [{ id: run.trace_id, label: `${name} at ${bucketLabel(run.started_at, hours)}`, value: run.duration_ms, note: run.errors ? "It had an error" : undefined }]
        : [];
    })
    .slice(0, most));

/** The newest runs that failed: what ran and when, then the step that failed and what it said. */
export const failedRuns = (runs: Observability["failed"], hours: number) =>
  runs.map((run) => ({
    id: run.trace_id,
    label: `${runName(run) ?? "A run"} at ${bucketLabel(run.started_at, hours)}`,
    said: `${STEP_WORDS[run.failed_step] ?? run.failed_step}: ${run.error}`,
  }));

export const failedSteps = (steps: Observability["steps"]) =>
  steps.filter((step) => step.errors > 0).map((step) => ({ id: `${step.name} ${step.part}`, label: STEP_WORDS[step.name] ?? step.name, errors: step.errors, runs: step.runs }));

/** Steps that only hold other steps: their error is one of those below them. */
const HOLDERS: ReadonlySet<string> = new Set(["check_order", "ask_model", "investigate", "benchmark", "workflow", "api_request"]);

/** What kind of step the errors of the stretch were in, the most failed first. */
export function errorKind(steps: Observability["steps"]): string | undefined {
  const failed = steps.filter((step) => step.errors > 0).sort((a, b) => b.errors - a.errors);
  const leaves = failed.filter((step) => !HOLDERS.has(step.name));
  const names = [...new Set((leaves.length ? leaves : failed).map((step) => STEP_WORDS[step.name] ?? step.name))];
  return names.length ? `${names.length > 1 ? "Mostly " : ""}“${names[0]}”` : undefined;
}

/** The shortest stretch holding everything a day of figures holds: 1 hour, else 24. */
export function fitStretch({ buckets, bucket_minutes }: Pick<Observability, "buckets" | "bucket_minutes">): 1 | 24 {
  const first = buckets.findIndex((bucket) => bucket.orders || bucket.requests || bucket.errors);
  return first < 0 || (buckets.length - first) * bucket_minutes <= 60 ? 1 : 24;
}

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

/**
 * What the record's search is sent; "" when it is too little to send. A line says "Order 168" or "Row ORD-5512" and the
 * server stores only the id, so the word goes. It takes two characters, so a single digit is sent as the id holds it:
 * "005" in "chk-s005" for a business whose ids are numbered so, "-5" in "row-5" otherwise.
 */
export const needle = (typed: string, isNumbered = true): string => {
  const text = typed.trim().replace(/^(?:order|row|patient|batch|job|customer|shipment)\s+#?(?=\S*\d\S*$)/i, "");
  if (/^\d$/.test(text)) return `${isNumbered ? "00" : "-"}${text}`;
  return text.length >= 2 ? text.slice(0, 80) : "";
};
