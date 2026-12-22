import assert from "node:assert/strict";
import { test } from "node:test";
import { bestFixes, costFinding, flowOf, honestyFinding, honestyPoints, joinSmallRest, outcomeSeries, resultsFigures, runsOf, shownOf, trendsFinding, valueFinding, valueRows, worthFinding, worthReading, worthSoFar, type Point, type Status } from "./results.ts";
import { wordsFor } from "../labels/index.ts";

let seed = 5;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const noun = { one: "order", many: "orders" };
const STATUSES: Status[] = ["no_action", "no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined"];
const point = (status: Status, worth = 10, problem = "p1"): Point => ({
  decision_id: "d", external_row_id: "r", created_at: "2026-12-22T00:00:00Z", status, problem, certainty: 0.7, chance_bad: 0.6,
  unusual_score: 0, at_stake_usd: 100, cost_usd: 1, worth_usd: worth, check_ms: 1,
});
const make = (count: number) => Array.from({ length: count }, () => point(STATUSES[Math.floor(random() * 7)]!, Math.round(random() * 50), `p${Math.floor(random() * 3)}`));

test("only started fixes add up, and a cut starts again from zero", () => {
  const points = [point("auto_executed"), point("awaiting_approval"), point("approved"), point("declined")];
  assert.deepEqual(worthSoFar(points), [10, 10, 20, 20]);
  assert.deepEqual(worthSoFar(shownOf(points, 2, {}).points), [10, 10]);
});

test("an order keeps its number in the newest 50 as more arrive", () => {
  const sixty = make(60);
  assert.deepEqual([shownOf(sixty, 50, {}).numbers[0], shownOf(sixty, 50, {}).numbers.at(-1)], [11, 60]);
  const after = shownOf([...sixty, point("approved")], 50, {});
  assert.deepEqual([after.numbers[0], after.numbers.at(-1)], [12, 61]);
  assert.equal(worthReading(after, noun).span(0, 1), "Orders 12 to 13");
});

test("loop: filtering, the flow and the runs lose and invent no order", () => {
  for (let run = 0; run < 200; run += 1) {
    const points = make(Math.floor(random() * 130));
    const problem = `p${Math.floor(random() * 3)}`;
    const shown = shownOf(points, random() < 0.5 ? null : 50, { problem });
    assert.ok(shown.points.every((one) => one.problem === problem));
    const all = shownOf(points, null, {});
    const flow = flowOf(all.points);
    assert.equal(flow.filter((link) => link.source === "arrived").reduce((sum, link) => sum + link.orders, 0), points.length);
    const runs = runsOf(all);
    assert.ok(runs.length <= 24);
    assert.equal(runs.reduce((sum, one) => sum + one.points.length, 0), points.length);
    assert.equal(new Set(runs.map((one) => one.label)).size, runs.length);
  }
});

test("findings on empty, zero and a tie", () => {
  assert.equal(worthFinding([], noun), "No orders to show");
  assert.equal(worthFinding([point("awaiting_approval")], noun), "No fix has been started on this order");
  assert.equal(trendsFinding([]), "No problem has come up");
  assert.equal(trendsFinding([{ name: "A", values: [1, 1] }]), "“A” is the commonest problem now");
  assert.deepEqual(bestFixes([{ changes: {}, suggested: 0, acted: 2, cost_usd: 0, worth_usd: 9 }]), []);
});

test("a value's share is over its own orders; a certainty range with no known outcome has no dot", () => {
  const rows = valueRows([{ column: "c", value: "x", orders: 4, problems: { a: 1 } }, { column: "other", value: "y", orders: 9, problems: {} }], "c", ["a", "b"]);
  assert.deepEqual(rows, [{ value: "x", orders: 4, shares: [{ had: 1, share: 0.25 }, { had: 0, share: 0 }] }]);
  const bins = [{ from_share: 0.5, to_share: 0.6, orders: 3, average_certainty: 0.55, known: 0, right: null }];
  assert.equal(honestyPoints(bins)[0]!.was, null);
  assert.equal(honestyFinding(bins), "No outcome is known yet, so its certainty cannot be checked");
});

test("the worth sentence counts the fixes started, not the orders shown", () => {
  const points = [point("approved", 40), ...Array.from({ length: 199 }, () => point("no_action", 0))];
  assert.equal(worthFinding(points, noun), "1 fix started, out of 200 orders, is expected to be worth $40");
  assert.equal(worthFinding([point("auto_executed", 0), { ...point("approved"), worth_usd: null }], noun), "2 fixes started, out of 2 orders, are expected to be worth $0");
});

test("a fix whose worth after the cost is below the cost still pays: it brings in the two together", () => {
  assert.equal(costFinding([{ name: "A", cost: 20, worth: 15 }, { name: "B", cost: 5, worth: 4 }]), "“B” is expected to bring in the most for each dollar it costs, $1.80");
  assert.equal(costFinding([{ name: "A", cost: 0, worth: 15 }]), "“A” costs nothing and is expected to bring in $15");
});

test("loop: the newest group is full, only the oldest may be short, and labels name real orders", () => {
  for (let size = 1; size <= 200; size += 1) {
    const runs = runsOf(shownOf(make(size), null, {}));
    assert.equal(runs.at(-1)!.last, size);
    assert.equal(runs[0]!.first, 1);
    const full = runs.at(-1)!.points.length;
    assert.ok(runs.slice(1).every((run) => run.points.length === full && !run.isShort));
    assert.equal(runs[0]!.isShort, runs[0]!.points.length < full);
  }
  const runs = runsOf(shownOf(make(169), null, {}));
  assert.deepEqual([runs.length, runs[0]!.label, runs.at(-1)!.label], [22, "1", "162–169"]);
});

test("under a filter a group with no such order stays, as zero", () => {
  const points = Array.from({ length: 200 }, (_, index) => point("declined", 0, index < 9 || (index >= 189 && index < 198) ? "late" : "other"));
  const runs = runsOf(shownOf(points, null, { problem: "late" }));
  assert.equal(runs.length, runsOf(shownOf(points, null, {})).length);
  assert.ok(runs.some((run) => run.points.length === 0));
  assert.equal(runs.reduce((sum, run) => sum + run.points.length, 0), 18);
});

test("an approved fix and one started alone are one outcome, in the flow, the filter and the layers", () => {
  const points = [point("approved"), point("auto_executed")];
  assert.deepEqual(flowOf(points).map((link) => [link.target, link.orders]), [["problem:p1", 2], ["auto_executed", 2]]);
  assert.equal(shownOf(points, null, { status: "auto_executed" }).points.length, 2);
  const layers = outcomeSeries(runsOf(shownOf(points, null, {})), wordsFor("fintech_checkout"));
  assert.equal(layers.length, 1);
  assert.deepEqual([layers[0]!.label, layers[0]!.values.every((value) => value === 1)], ["Started a fix", true]);
});

test("a value's share is said as what it looked like, not as what happened", () => {
  assert.equal(valueFinding([{ label: "x", shares: [{ share: 0.5 }] }], ["Late"]), "With “x”, 50 in 100 looked like “Late”");
});

test("the four totals are over the orders shown, so they follow the filter", () => {
  const points = [point("auto_executed", 10, "a"), point("awaiting_approval", 7, "b"), point("no_action", 0, "a")];
  const values = (filter: Parameters<typeof shownOf>[2]) => resultsFigures(shownOf(points, null, filter), noun).map((figure) => figure.value);
  assert.deepEqual(values({}), [10, 1, 1, 200]);
  assert.deepEqual(values({ problem: "b" }), [0, 0, 1, 100]);
});

test("loop: a small oldest rest joins its neighbour, no order is lost, and the shares of each group make 100 in 100", () => {
  for (let size = 1; size <= 200; size += 1) {
    const runs = joinSmallRest(runsOf(shownOf(make(size), null, {})));
    assert.equal(runs.reduce((sum, run) => sum + run.points.length, 0), size);
    assert.equal(runs[0]!.first, 1);
    if (runs.length > 1) assert.ok(runs[0]!.points.length >= runs.at(-1)!.points.length / 2);
    const layers = outcomeSeries(runs, wordsFor("fintech_checkout"));
    runs.forEach((_, at) => assert.ok(Math.abs(layers.reduce((sum, layer) => sum + layer.values[at]!, 0) - 1) < 1e-9));
  }
  assert.equal(joinSmallRest(runsOf(shownOf(make(169), null, {})))[0]!.label, "1–9");
});

test("loop: with a filter no group is empty or thin, none is lost, and no order is not 0%", () => {
  for (let size = 1; size <= 200; size += 1) {
    const shown = shownOf(make(size), null, { problem: "p1" });
    const cut = runsOf(shown);
    const runs = joinSmallRest(cut);
    assert.equal(runs.reduce((sum, run) => sum + run.points.length, 0), shown.points.length);
    assert.deepEqual([runs[0]!.first, runs.at(-1)!.last], [1, size]);
    runs.slice(1).forEach((run, at) => assert.equal(run.first, runs[at]!.last + 1));
    const half = (cut.at(-1)!.last - cut.at(-1)!.first + 1) / 2;
    if (runs.length > 1) assert.ok(runs.every((run) => run.points.length >= half));
  }
  const none = runsOf(shownOf(make(9), null, { problem: "nobody" }));
  assert.ok(outcomeSeries(runsOf(shownOf([point("approved", 1, "a"), point("approved", 1, "b")], null, { problem: "b" })), wordsFor("fintech_checkout"))[0]!.values[0] === null);
  assert.deepEqual(outcomeSeries(joinSmallRest(none), wordsFor("fintech_checkout")), []);
});

test("a few orders either way are no trend", () => {
  assert.equal(trendsFinding([{ name: "A", values: [1, 3, 1] }, { name: "B", values: [0, 1, 0] }]), "“A” is the commonest problem now");
  assert.equal(trendsFinding([{ name: "A", values: [20, 24] }]), "“A” is the commonest problem now");
  assert.equal(trendsFinding([{ name: "A", values: [2, 3, 6, 7] }]), "“A” is coming up more often than it did");
});
