import assert from "node:assert/strict";
import { test } from "node:test";
import type { ArenaRunRecord, Decision } from "./api/types.ts";
import { count, proofFigures, proofFinding, stakePoints, stakeFinding, contestOf, dayParts, lastStation, limitFinding, nextHero, stakeLead, statusFinding } from "./front.ts";
import type { Part, WorkflowRun } from "./api/types.ts";

test("money at stake runs oldest first and skips fine orders", () => {
  const order = (id: string, status: string, usd: number) => ({ id, execution_status: status, value_at_risk_usd: usd, created_at: "2026-12-22T10:11:12.5Z" }) as Decision;
  const points = stakePoints([order("c", "approved", 5), order("b", "no_action", 100), order("a", "awaiting_approval", 7)], (o) => o.id);
  assert.deepEqual(points.map((point) => [point.id, point.total]), [["a", 7], ["b", 7], ["c", 12]]);
  assert.equal(points[0]!.at, "10:11:12");
});

test("the proof takes the newest finished run and names where it is behind", () => {
  const run = (anchors: number, ours: number | null, theirs: number) =>
    ({ anchor_count: anchors, lanes: [{ lane: "rowzero_gpu", macro_f1: ours, p95_latency_ms: 70, ece: 0.2 }, { lane: "cold_start_xgboost", macro_f1: theirs, p95_latency_ms: 1, ece: 0.1 }] }) as unknown as ArenaRunRecord;
  const proof = proofFigures({ shop: [run(4, null, 0.9), run(4, 0.6, 0.1), run(4, 0.1, 0.9), run(8, 0.3, 0.5)], clinic: [] });
  assert.equal(proof.compared, 2);
  assert.deepEqual(proof.behind.map((cell) => cell.anchors), [8]);
  assert.deepEqual(proof.curve.map((row) => [row.anchors, Math.round(row.rowzero)]), [[4, 60], [8, 30]]);
  assert.deepEqual(proof.lessHonest, { worse: 2, of: 2 });
  assert.equal(proofFinding(proof), "RowZero scored higher than XGBoost in 1 of 2 comparisons");
  assert.equal(proofFigures({}).speed, null);
});

test("sentences are right for none and for one", () => {
  assert.equal(count(1, "example"), "1 example");
  assert.equal(count(0, "example"), "0 examples");
  assert.equal(stakeFinding("$0", 0), "No order has come in yet");
  assert.equal(stakeFinding("$5", 1), "$5 was at stake on the latest order");
  assert.equal(stakeFinding("$5", 2), "$5 was at stake on the latest 2 orders");
});

test("the front page's order walks five stations, then the next order", () => {
  let at = { order: 0, station: 0 };
  for (let step = 0; step < 5; step += 1) at = nextHero(at, 2, 4);
  assert.deepEqual(at, { order: 1, station: 0 });
  for (let step = 0; step < 5; step += 1) at = nextHero(at, 2, 4);
  assert.deepEqual(at, { order: 0, station: 0 });
});

test("an order that waits for a yes rests at You approve", () => {
  assert.equal(lastStation({ execution_status: "awaiting_approval" }), 3);
  assert.equal(lastStation({ execution_status: "auto_executed" }), 4);
  assert.deepEqual(nextHero({ order: 0, station: 3 }, 2, 3), { order: 1, station: 0 });
});

test("chart titles are computed and fit any name", () => {
  assert.equal(stakeLead("Tiny cracks from tool shaking"), "Most money at stake: tiny cracks from tool shaking");
  const dot = (id: string, cost: number) => ({ id, label: id, cost, worth: 1 });
  assert.equal(limitFinding([dot("a", 25), dot("b", 26)], 25), "1 of 2 fixes would start alone at up to $25");
  assert.equal(limitFinding([], 25), "No fix has been priced yet");
});

test("a day has 24 bars spaced as the API spaces them, hollow where nothing was checked", () => {
  const now = Date.parse("2026-12-22T09:30:00Z");
  const bar = (at: string) => ({ at, latency_ms: null, samples: 60, running: 60 });
  const api = { part: "api", state: "running", uptime: [bar("2026-12-21T09:30:00Z"), bar("2026-12-22T08:30:00Z")] } as unknown as Part;
  const ai = { part: "ai", state: "not_connected", uptime: [bar("2026-12-22T08:30:00Z")] } as unknown as Part;
  for (const clock of [now - 60_000, now, now + 60_000]) {
    const [day, off] = dayParts([api, ai], clock);
    assert.deepEqual(day!.uptime.map((one) => one.samples > 0), Array.from({ length: 24 }, (_, i) => i === 0 || i === 23));
    assert.equal(off!.uptime.length, 24);
    assert.ok(off!.uptime.every((one) => one.samples === 0));
  }
});

test("a part without a key is no fault", () => {
  assert.equal(statusFinding([{ label: "API", tone: "safe" }, { label: "AI", tone: "neutral" }]), "Everything that is connected is running");
  assert.equal(statusFinding([{ label: "API", tone: "critical" }]), "API is not running");
});

const run = (live: number, next: number, status = "done", offered = false) =>
  ({
    kind: "improve_models",
    status,
    started_at: "2026-12-22T08:00:00Z",
    steps: [
      { name: "final_exam", facts: { results: [{ job: "problem", new: next, live }] } },
      { name: "go_live", facts: { live: offered ? [{ job: "problem" }] : [] } },
    ],
  }) as unknown as WorkflowRun;

test("the contest says who won, also when the new model lost", () => {
  assert.equal(contestOf([run(74, 61)])!.finding, "The new model lost, 61 to 74, and was not put to use");
  const marked = (contest: ReturnType<typeof contestOf>) => contest!.rows.filter((row) => row.isLive).map((row) => row.id);
  assert.deepEqual(marked(contestOf([run(74, 61)])), ["before"]);
  assert.deepEqual(marked(contestOf([run(61, 74, "done", true)])), ["new"]);
  assert.equal(contestOf([run(61, 74, "done", true)])!.finding, "The new model beat the one before, 74 to 61, and was put to use");
  assert.equal(contestOf([]), null);
  assert.equal(contestOf([{ ...run(1, 2), steps: [] }]), null);
});
