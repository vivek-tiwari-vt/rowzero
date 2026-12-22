import assert from "node:assert/strict";
import { test } from "node:test";
import type { ArenaRunRecord, ArenaSummary, LaneMetrics } from "./api/types.ts";
import { arenaReducer, chartRows, initialArenaState, laneView, learningCurve, runRows, type ArenaState } from "./arena.ts";

const progress = (lane: "cold_start_xgboost" | "rowzero_gpu", done: number, f1 = 0.5) =>
  ({ type: "event", event: { event: "arena_progress", data: { lane, done, total: 100, macro_f1: f1, net_saved_usd: done * 10 } } }) as const;

const started = arenaReducer(initialArenaState, { type: "start", slug: "w" });

test("progress events build one series per lane, ordered and deduped by rows done", () => {
  let state = arenaReducer(started, progress("cold_start_xgboost", 50));
  state = arenaReducer(state, progress("cold_start_xgboost", 25));
  state = arenaReducer(state, progress("cold_start_xgboost", 50, 0.7));
  assert.deepEqual(state.points.cold_start_xgboost.map((p) => [p.done, p.macroF1]), [[25, 0.5], [50, 0.7]]);
});

test("chartRows merges lanes on the shared x value", () => {
  let state = arenaReducer(started, progress("cold_start_xgboost", 25));
  state = arenaReducer(state, progress("rowzero_gpu", 25, 0.9));
  state = arenaReducer(state, progress("rowzero_gpu", 50, 0.95));
  assert.deepEqual(chartRows(state.points, "macroF1"), [
    { done: 25, cold_start_xgboost: 0.5, rowzero_gpu: 0.9 },
    { done: 50, rowzero_gpu: 0.95 },
  ]);
});

test("lane views: waiting, running, then the summary decides done or skipped", () => {
  let state = arenaReducer(started, progress("cold_start_xgboost", 25));
  assert.deepEqual(laneView(state, "cold_start_xgboost"), { kind: "running", done: 25, total: 100 });
  assert.deepEqual(laneView(state, "rowzero_gpu"), { kind: "waiting" });
  const lanes = [
    { lane: "cold_start_xgboost", status: "completed", detail: "d" },
    { lane: "csv_prompt_llm", status: "skipped", detail: "No key" },
  ] as LaneMetrics[];
  state = arenaReducer(state, { type: "event", event: { event: "arena_summary", data: { lanes, test_row_count: 80, zero_day_start: 60 } as ArenaSummary } });
  state = arenaReducer(state, { type: "end" });
  assert.equal(laneView(state, "cold_start_xgboost").kind, "done");
  assert.deepEqual(laneView(state, "csv_prompt_llm"), { kind: "skipped", detail: "No key" });
  assert.equal(laneView(state, "rowzero_gpu").kind, "stopped");
});

test("arena_error finishes the run and keeps what arrived; start clears it", () => {
  let state: ArenaState = arenaReducer(started, progress("cold_start_xgboost", 25));
  state = arenaReducer(state, { type: "event", event: { event: "arena_error", data: { message: "boom" } } });
  assert.equal(state.status, "finished");
  assert.equal(state.error, "boom");
  assert.equal(state.points.cold_start_xgboost.length, 1);
  state = arenaReducer(state, { type: "start", slug: "w" });
  assert.deepEqual([state.status, state.error, state.points.cold_start_xgboost.length], ["running", null, 0]);
});

test("laneView is idle before the first run", () => {
  assert.deepEqual(laneView(initialArenaState, "rowzero_gpu"), { kind: "idle" });
});

const stored = (id: string, at: string, anchors: number, lanes: Partial<Record<string, [number, number] | "skipped">>) =>
  ({
    run_id: id,
    created_at: at,
    anchor_count: anchors,
    test_row_count: 100,
    lanes: ["cold_start_xgboost", "csv_prompt_llm", "rowzero_gpu"].map((lane) => {
      const entry = lanes[lane];
      return !entry || entry === "skipped" ? { lane, status: "skipped", detail: "No key" } : { lane, status: "completed", detail: "", macro_f1: entry[0], net_saved_usd: entry[1] };
    }),
  }) as unknown as ArenaRunRecord;

test("showing a stored run fills the summary, clears progress, and says it is stored", () => {
  const run = stored("a", "2026-12-21T18:40:00", 8, { cold_start_xgboost: [0.5, 10], rowzero_gpu: [0.9, 50] });
  const state = arenaReducer(initialArenaState, { type: "show", slug: "w", run });
  assert.deepEqual([state.status, state.storedAt, state.summary?.run_id], ["finished", "2026-12-21T18:40:00", "a"]);
  assert.equal(state.summary?.zero_day_start, undefined);
  assert.equal(laneView(state, "rowzero_gpu").kind, "done");
  assert.deepEqual(laneView(state, "csv_prompt_llm"), { kind: "skipped", detail: "No key" });
});

test("a live run replaces a stored one, and a stored run never replaces a running one", () => {
  const run = stored("a", "2026-12-21T18:40:00", 8, { rowzero_gpu: [0.9, 50] });
  const shown = arenaReducer(initialArenaState, { type: "show", slug: "w", run });
  const live = arenaReducer(shown, { type: "start", slug: "w" });
  assert.deepEqual([live.status, live.storedAt, live.summary], ["running", null, null]);
  assert.equal(arenaReducer(live, { type: "show", slug: "w", run }), live);
});

test("the learning curve takes the newest run at each budget, ascending, and leaves skipped lanes out", () => {
  const runs = [
    stored("new8", "2026-12-21T19:00:00", 8, { cold_start_xgboost: [0.6, 1], rowzero_gpu: [0.9, 2] }),
    stored("4", "2026-12-21T18:50:00", 4, { rowzero_gpu: [0.7, 3] }),
    stored("old8", "2026-12-21T18:40:00", 8, { cold_start_xgboost: [0.1, 1], rowzero_gpu: [0.2, 2], csv_prompt_llm: [0.3, 3] }),
  ];
  assert.deepEqual(learningCurve(runs), [
    { anchors: 4, rowzero_gpu: 0.7 },
    { anchors: 8, cold_start_xgboost: 0.6, rowzero_gpu: 0.9 },
  ]);
  assert.deepEqual(learningCurve([]), []);
});

test("run rows keep the order and give null for a lane that did not complete", () => {
  const rows = runRows([stored("a", "2026-12-21T18:40:00", 8, { cold_start_xgboost: [0.5, -4], csv_prompt_llm: "skipped" })]);
  assert.deepEqual(rows[0].lanes, { cold_start_xgboost: { macroF1: 0.5, net: -4 }, csv_prompt_llm: null, rowzero_gpu: null });
  assert.deepEqual([rows[0].id, rows[0].anchors, rows[0].testRows], ["a", 8, 100]);
});

test("a stored run shown after a failed one keeps why it failed; a later choice clears it", () => {
  const run = { run_id: "r", anchor_count: 8, test_row_count: 10, lanes: [], created_at: "2026-12-22T00:00:00Z" } satisfies ArenaRunRecord;
  let state = arenaReducer(initialArenaState, { type: "start", slug: "a" });
  state = arenaReducer(state, { type: "event", event: { event: "arena_error", data: { message: "no worker" } } });
  state = arenaReducer(state, { type: "show", slug: "a", run });
  assert.equal(state.error, "no worker");
  assert.equal(state.summary?.run_id, "r");
  assert.equal(arenaReducer(state, { type: "show", slug: "a", run }).error, null);
});
