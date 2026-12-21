import type { ArenaEvent, ArenaProgress, ArenaRunRecord, ArenaSummary, LaneMetrics } from "./api/types.ts";

export type ArenaLane = ArenaProgress["lane"];

/** In the order the API runs them. */
export const LANES: readonly { id: ArenaLane; name: string; description: string }[] = [
  { id: "cold_start_xgboost", name: "Cold-start XGBoost", description: "Gradient-boosted trees fitted on the anchor rows alone." },
  { id: "csv_prompt_llm", name: "CSV-in-prompt LLM", description: "A language model given the anchor rows as CSV in its prompt." },
  { id: "rowzero_gpu", name: "RowZero", description: "The policy and the anchor rows, scored by the GPU worker's engine." },
];

export interface LanePoint {
  done: number;
  total: number;
  macroF1: number;
  net: number;
}

/** What the tiles read: a live summary, or a stored run, which has no zero-day figures. */
export type ArenaResult = Pick<ArenaSummary, "run_id" | "anchor_count" | "test_row_count" | "lanes"> & { zero_day_start?: number | null };

export interface ArenaState {
  slug: string | null;
  status: "idle" | "running" | "finished";
  points: Record<ArenaLane, LanePoint[]>;
  summary: ArenaResult | null;
  error: string | null;
  /** When the stored run on screen ran; null for a live run. A stored run has no progress events. */
  storedAt: string | null;
}

const emptyPoints = (): Record<ArenaLane, LanePoint[]> => ({ cold_start_xgboost: [], csv_prompt_llm: [], rowzero_gpu: [] });

export const initialArenaState: ArenaState = { slug: null, status: "idle", points: emptyPoints(), summary: null, error: null, storedAt: null };

export type ArenaAction = { type: "start"; slug: string } | { type: "show"; slug: string; run: ArenaRunRecord } | { type: "event"; event: ArenaEvent } | { type: "end" };

export function arenaReducer(state: ArenaState, action: ArenaAction): ArenaState {
  switch (action.type) {
    case "start":
      return { slug: action.slug, status: "running", points: emptyPoints(), summary: null, error: null, storedAt: null };
    case "show": {
      if (state.status === "running" && state.slug === action.slug) return state;
      const { run } = action;
      const summary = { run_id: run.run_id, anchor_count: run.anchor_count, test_row_count: run.test_row_count, lanes: run.lanes };
      return { slug: action.slug, status: "finished", points: emptyPoints(), summary, error: null, storedAt: run.created_at };
    }
    case "end":
      return state.status === "running" ? { ...state, status: "finished" } : state;
    case "event": {
      const { event } = action;
      if (event.event === "arena_summary") return { ...state, summary: event.data };
      if (event.event === "arena_error") return { ...state, error: event.data.message, status: "finished" };
      const { lane, done, total, macro_f1, net_saved_usd } = event.data;
      const point = { done, total, macroF1: macro_f1, net: net_saved_usd };
      const kept = state.points[lane].filter((existing) => existing.done !== done);
      return { ...state, points: { ...state.points, [lane]: [...kept, point].sort((a, b) => a.done - b.done) } };
    }
  }
}

export type LaneView =
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "running"; done: number; total: number }
  | { kind: "done"; metrics: LaneMetrics }
  | { kind: "skipped"; detail: string }
  | { kind: "stopped" };

export function laneView(state: ArenaState, lane: ArenaLane): LaneView {
  if (state.status === "idle") return { kind: "idle" };
  const metrics = state.summary?.lanes.find((entry) => entry.lane === lane);
  if (metrics) return metrics.status === "skipped" ? { kind: "skipped", detail: metrics.detail } : { kind: "done", metrics };
  const last = state.points[lane].at(-1);
  if (state.status === "finished") return { kind: "stopped" };
  return last ? { kind: "running", done: last.done, total: last.total } : { kind: "waiting" };
}

export type ChartRow = { done: number } & Partial<Record<ArenaLane, number>>;

/** One row per `done` value over all lanes, so one line per lane shares the x axis. */
export function chartRows(points: ArenaState["points"], field: "macroF1" | "net"): ChartRow[] {
  const rows = new Map<number, ChartRow>();
  for (const { id } of LANES) {
    for (const point of points[id]) {
      const row = rows.get(point.done) ?? { done: point.done };
      row[id] = point[field];
      rows.set(point.done, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.done - b.done);
}

/** The x axis ends at the number of test rows: from the summary, else from the progress events. */
export function rowTotal(state: ArenaState): number {
  if (state.summary) return state.summary.test_row_count;
  return Math.max(0, ...LANES.flatMap(({ id }) => state.points[id].map((point) => point.total)));
}

export const hasProgress = (state: ArenaState) => LANES.some(({ id }) => state.points[id].length > 0);

/** The completed lane with the highest net saved; the first of equals. Null when no completed lane reported one. */
export function winnerLane(summary: ArenaResult | null): ArenaLane | null {
  let best: { lane: ArenaLane; net: number } | null = null;
  for (const entry of summary?.lanes ?? []) {
    if (entry.status === "completed" && entry.net_saved_usd !== null && (best === null || entry.net_saved_usd > best.net)) best = { lane: entry.lane, net: entry.net_saved_usd };
  }
  return best?.lane ?? null;
}

export const DRAWN_LIVE = "Drawn while a run is live";
export const RUN_TO_FILL = "Run the benchmark to fill this";

/** What an empty chart frame says, or null when the chart has data. `progress` charts are fed by events, `summary` charts by the final summary. */
export function emptyNote(state: ArenaState, source: "progress" | "summary"): string | null {
  if (source === "progress" ? hasProgress(state) : state.summary !== null) return null;
  if (state.storedAt !== null) return DRAWN_LIVE;
  if (state.status === "idle") return RUN_TO_FILL;
  if (state.status === "running") return source === "progress" ? "Fills as the lanes score rows" : "Fills when the run finishes";
  return source === "progress" ? "No lane reported progress" : "The run ended without a summary";
}

/** Macro-F1 is a fraction: two decimals. */
export const score = (value: number | null): string => (value === null ? "—" : value.toFixed(2));

/** One figure per lane from the summary; null where the lane is missing or the API reported none. */
export function laneFigures(summary: ArenaResult | null, field: "p95_latency_ms" | "cost_per_10k_usd"): Record<ArenaLane, number | null> | null {
  if (!summary) return null;
  const figure = (lane: ArenaLane) => summary.lanes.find((entry) => entry.lane === lane)?.[field] ?? null;
  return { cold_start_xgboost: figure("cold_start_xgboost"), csv_prompt_llm: figure("csv_prompt_llm"), rowzero_gpu: figure("rowzero_gpu") };
}

const laneOf = (run: ArenaRunRecord, lane: ArenaLane) => run.lanes.find((entry) => entry.lane === lane);

/** One point of the learning curve: Macro-F1 of each lane that ran, at one anchor budget. */
export type CurveRow = { anchors: number } & Partial<Record<ArenaLane, number>>;

/** Runs are newest first. One row per budget, from the newest run at it, in ascending budget order; a lane that did not complete or has no Macro-F1 is left out of its row. */
export function learningCurve(runs: readonly ArenaRunRecord[]): CurveRow[] {
  const newest = new Map<number, ArenaRunRecord>();
  for (const run of runs) if (!newest.has(run.anchor_count)) newest.set(run.anchor_count, run);
  return [...newest.values()]
    .sort((a, b) => a.anchor_count - b.anchor_count)
    .map((run) => {
      const row: CurveRow = { anchors: run.anchor_count };
      for (const { id } of LANES) {
        const metrics = laneOf(run, id);
        if (metrics?.status === "completed" && metrics.macro_f1 != null) row[id] = metrics.macro_f1;
      }
      return row;
    });
}

export interface RunRow {
  id: string;
  createdAt: string;
  anchors: number;
  testRows: number;
  /** Null where the lane was skipped or the API reported no figure. */
  lanes: Record<ArenaLane, { macroF1: number | null; net: number | null } | null>;
}

/** One table row per stored run, in the order given (newest first). */
export function runRows(runs: readonly ArenaRunRecord[]): RunRow[] {
  const cell = (run: ArenaRunRecord, lane: ArenaLane) => {
    const metrics = laneOf(run, lane);
    return metrics?.status === "completed" ? { macroF1: metrics.macro_f1 ?? null, net: metrics.net_saved_usd ?? null } : null;
  };
  return runs.map((run) => ({
    id: run.run_id,
    createdAt: run.created_at,
    anchors: run.anchor_count,
    testRows: run.test_row_count,
    lanes: { cold_start_xgboost: cell(run, "cold_start_xgboost"), csv_prompt_llm: cell(run, "csv_prompt_llm"), rowzero_gpu: cell(run, "rowzero_gpu") },
  }));
}

/** Moves label baselines apart so neighbours are at least `gap` px apart, keeping them inside [min, max]. Order by input value is kept. */
export function spreadLabels(ys: number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((_, index) => index).sort((a, b) => ys[a] - ys[b]);
  const placed = order.map((index) => Math.max(min, ys[index]));
  for (let i = 1; i < placed.length; i += 1) placed[i] = Math.max(placed[i], placed[i - 1] + gap);
  const last = placed.length - 1;
  if (last >= 0) placed[last] = Math.min(placed[last], max);
  for (let i = last - 1; i >= 0; i -= 1) placed[i] = Math.min(placed[i], placed[i + 1] - gap);
  const result = new Array<number>(ys.length);
  order.forEach((index, i) => {
    result[index] = placed[i];
  });
  return result;
}
