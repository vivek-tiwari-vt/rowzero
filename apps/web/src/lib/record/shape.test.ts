import assert from "node:assert/strict";
import { test } from "node:test";
import type { Observability, Part } from "../api/types.ts";
import { kindsOf, WRONG_KINDS } from "./kinds.ts";
import { aiRows, BANDS, costText, errorKind, fitStretch, inKind, slowRuns, slowSteps, speedBins, speedGrid, requestName, failedRuns, uptimeRows, needle, orderName } from "./shape.ts";

let seed = 3;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

test("the grid holds every order, and a missing cell is zero", () => {
  for (let run = 0; run < 100; run++) {
    const buckets = Array.from({ length: 1 + random(48) }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 21, 0, i * 30)).toISOString() })) as Observability["buckets"];
    const speed = buckets.flatMap((bucket) => BANDS.flatMap((band) => (random(3) ? [] : [{ at: bucket.at, from_ms: band.from, to_ms: null, orders: 1 + random(9) }])));
    const total = speed.reduce((sum, cell) => sum + cell.orders, 0);
    const grid = speedGrid({ buckets, speed, hours: 24 });
    assert.equal(grid.rows.flatMap((row) => row.cells).reduce((sum, cell) => sum + cell.value!, 0), total);
    assert.equal(grid.rows[0].cells.length, grid.columns.length);
  }
});

test("a step that holds others is not ranked beside them", () => {
  const steps = ["check_order", "ask_model", "model_compute", "save"].map((name, i) => ({ name, part: "api", runs: 1, errors: 0, p50_ms: 1, p95_ms: 100 - i, max_ms: 100 })) as Observability["steps"];
  assert.deepEqual(slowSteps(steps).map((step) => step.label), ["The model works it out", "Save"]);
});

test("an unpriced model never reads as free", () => {
  const use = (cost_usd: number | null) => ({ model: "m", role: "fast", calls: 1, errors: 0, prompt_tokens: 100, completion_tokens: 100, cost_usd });
  assert.equal(aiRows([use(1), use(null)])[0].cost, null);
  assert.equal(aiRows([use(1), use(2)])[0].cost, 3);
  assert.equal(aiRows([use(1)])[0].words, 150);
  assert.equal(costText(null), "no price set");
  assert.equal(costText(0.0004), "$0.0004");
  assert.equal(costText(0.00002), "under $0.0001");
});

test("a part never checked in an hour is unknown, not down", () => {
  const rows = uptimeRows([{ part: "model", state: "not_connected", detail: "", latency_ms: null, since: null, uptime: [{ at: "2026-12-21T00:00:00Z", samples: 0, running: 0, latency_ms: null }] }] as Part[]);
  assert.equal(rows[0].bars[0].share, null);
});

test("the failure filter leaves good news out of what went wrong", () => {
  assert.deepEqual(kindsOf("all"), []);
  assert.ok(kindsOf("problems").includes("part_up"));
  assert.ok(!WRONG_KINDS.includes("part_up"));
  assert.ok(kindsOf("apps").includes("delivery_failed"));
});

test("a run is named by its order, never by a raw id", () => {
  const runs = [{ trace_id: "t", name: "check_order", started_at: "2026-12-21T10:05:00Z", duration_ms: 9, errors: 1, external_row_id: "row-12", workspace_slug: "fintech_checkout" }] as Observability["slowest"];
  assert.match(slowRuns(runs, 168)[0].label, /^Order 12 at 21 Dec,? 10:05$/);
  assert.deepEqual(slowRuns(runs, 24), [{ id: "t", label: "Order 12 at 10:05", value: 9, figure: "9.0 ms", note: "It had an error" }]);
});

test("the day's share of passed checks weighs every check alike", () => {
  const hour = (samples: number, running: number) => ({ at: "2026-12-21T00:00:00Z", samples, running, latency_ms: null });
  const [row] = uptimeRows([{ part: "model", state: "running", detail: "", latency_ms: null, since: null, uptime: [hour(1, 0), hour(60, 60)] }] as Part[]);
  assert.equal(row.passed, 60 / 61);
});

test("the stretch it starts with is the shortest that holds everything", () => {
  for (let run = 0; run < 100; run++) {
    const count = 48;
    const from = random(count);
    const buckets = Array.from({ length: count }, (_, i) => ({ orders: i === from ? 1 : 0, requests: i > from ? random(2) : 0, errors: 0 })) as Observability["buckets"];
    assert.equal(fitStretch({ buckets, bucket_minutes: 30 }), (count - from) * 30 <= 60 ? 1 : 24);
  }
  assert.equal(fitStretch({ buckets: [], bucket_minutes: 30 }), 1);
});

test("a long request is named by what was asked, and left out without words", () => {
  assert.equal(requestName({ method: "GET", route: "/api/v1/workspaces/{slug}/insights" }), "Loading the figures of Results");
  assert.equal(requestName({ method: "GET", route: "/workspaces/{slug}/insights" }), "Loading the figures of Results");
  assert.equal(requestName({ method: "GET", route: "unmatched" }), undefined);
  const runs = [null, "/auth/sign-in"].map((route, i) => ({ trace_id: String(i), name: "api_request", method: "POST", route, started_at: "2026-12-21T10:05:00Z", duration_ms: 9, errors: 0 })) as Observability["slowest"];
  assert.deepEqual(slowRuns(runs, 24).map((run) => run.label), ["Signing in at 10:05"]);
});

test("a run that failed is listed even without words for it, with the step and what it said", () => {
  const failed = [{ trace_id: "t", name: "api_request", route: null, started_at: "2026-12-21T10:05:00Z", failed_step: "save", error: "The database did not answer." }] as Observability["failed"];
  assert.deepEqual(failedRuns(failed, 24), [{ id: "t", label: "A run at 10:05", said: "Save: The database did not answer." }]);
});

test("the histogram names the API's own bins", () => {
  const bins = [[0, 5], [200, 400], [800, 2000], [2000, null]].map(([from_ms, to_ms]) => ({ from_ms: from_ms!, to_ms, orders: 1 }));
  assert.deepEqual(speedBins(bins).map((bin) => bin.label), ["Under 5 ms", "200 to 400 ms", "800 ms to 2 s", "Over 2 s"]);
});

test("the errors are said by the step that failed, not by what held it", () => {
  const step = (name: string, errors: number) => ({ name, errors }) as Observability["steps"][number];
  assert.equal(errorKind([step("check_order", 4), step("save", 3), step("ai_call", 1)]), "Mostly “Save”");
  assert.equal(errorKind([step("api_request", 2)]), "“Request”");
  assert.equal(errorKind([step("save", 0)]), undefined);
});

test("a list of times shares one unit, and a job is named by its workflow", () => {
  const runs = [15_883, 8_055].map((duration_ms, i) => ({ trace_id: String(i), name: "workflow", workflow: "health_round", started_at: "2026-12-21T10:05:00Z", duration_ms, errors: 0 })) as Observability["slowest"];
  assert.equal(requestName({ workflow: "health_round" }), "Check that everything works");
  assert.deepEqual(slowRuns(runs, 24).map((run) => run.figure), ["16\u00a0s", "8\u00a0s"]);
  assert.equal(requestName({ workflow: "new_kind" }), undefined);
});

test("a search for a line's own name is sent as what its id holds", () => {
  assert.deepEqual([needle("Order 168"), needle(" order  168 "), needle("CHK-S199"), needle("stolen card"), needle("a")], ["168", "168", "CHK-S199", "stolen card", ""]);
  assert.deepEqual([needle("Order 5"), needle("7"), needle("Row 3", false)], ["005", "007", "-3"]);
  assert.deepEqual([needle("Row ORD-5512", false), needle("Order ref-0a1b2c3d4e5f")], ["ORD-5512", "ref-0a1b2c3d4e5f"]);
  for (let digit = 1; digit <= 9; digit++) {
    assert.ok(`chk-s00${digit}`.includes(needle(`Order ${digit}`)));
    assert.ok(`row-${digit}`.includes(needle(`Row ${digit}`, false)));
  }
});

test("a part that is not connected is hollow, not down", () => {
  const hour = (running: number) => ({ at: "2026-12-21T00:00:00Z", samples: 2, running, latency_ms: null });
  const [row] = uptimeRows([{ part: "storage", state: "not_connected", detail: "", latency_ms: null, since: null, uptime: [hour(0), hour(2)] }] as Part[]);
  assert.deepEqual([row.bars.map((bar) => bar.share), row.passed], [[null, 1], null]);
});

test("a private copy's order is named in its template's words", () => {
  const run = { external_row_id: "row-168", workspace_slug: "saas_churn_guard_ab12cd34" };
  assert.equal(orderName(inKind(run, [{ slug: run.workspace_slug, industry_template: "saas_churn_guard" }])), "Customer 168");
});
