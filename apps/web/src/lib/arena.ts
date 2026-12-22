import { parts } from "./labels/general.ts";
import type { ArenaEvent, ArenaProgress, ArenaRunRecord, ArenaSummary, LaneMetrics } from "./api/types.ts";

export type ArenaLane = ArenaProgress["lane"];

/** In the order the API runs them. */
export const LANES: readonly { id: ArenaLane; name: string; color: "series-1" | "series-2" | "series-3"; description: string }[] = [
  { id: "rowzero_gpu", name: "RowZero", color: "series-1", description: "Gets the examples, and the rules it could turn into yes or no columns. Needs no training." },
  { id: "cold_start_xgboost", name: "Tree model", color: "series-2", description: "A tree model that needs training, here on the same few examples." },
  { id: "csv_prompt_llm", name: parts.readingAi, color: "series-3", description: "Given the examples as text." },
];

export interface LanePoint {
  done: number;
  total: number;
  macroF1: number;
  net: number;
}

/** What the tiles read: a live summary, or a stored run, which has no zero-day figures. */
export type ArenaResult = Pick<ArenaSummary, "run_id" | "anchor_count" | "test_row_count" | "lanes"> & { zero_day_start?: number | null; zero_day_rows?: number };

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
      // A run that failed or was stopped left no result: the stored one takes its place, and why it failed stays said.
      const error = state.slug === action.slug && !state.summary ? state.error : null;
      return { slug: action.slug, status: "finished", points: emptyPoints(), summary, error, storedAt: run.created_at };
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
