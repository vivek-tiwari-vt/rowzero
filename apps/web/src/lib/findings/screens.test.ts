import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../labels/index.ts";
import type { Row } from "../screens/rows.ts";
import { gridOf, groupName, largestFinding, leadFinding, ringParts, shareFinding, sourceOf, spreadOf, tableOf, trendFinding, withoutFine } from "./screens.ts";

const words = wordsFor("fintech_checkout");
const MEASURES = ["orders", "at_stake_usd", "worth_usd", "cost_usd", "certainty", "check_ms"];

let seed = 3;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const value = () => (random() < 0.2 ? null : random() < 0.2 ? 0 : Math.round(random() * 1000) / 4);

test("no headline breaks, whatever the figures", () => {
  for (let round = 0; round < 300; round += 1) {
    const measure = MEASURES[round % MEASURES.length];
    const items = Array.from({ length: round % 6 }, (_, at) => ({ label: `Group ${at}`, value: value() }));
    for (const finding of [leadFinding(items, measure, words), shareFinding(items, measure, words), trendFinding(items.map((item) => item.value), measure, words)]) {
      assert.ok(!/undefined|NaN|null|Infinity/.test(finding), finding);
    }
  }
});

test("a headline says who leads, or that they are level", () => {
  const items = [{ label: "A", value: 5 }, { label: "B", value: 9 }];
  assert.equal(leadFinding(items, "at_stake_usd", words), "B has the most money at stake: $9");
  assert.equal(leadFinding([items[0], { label: "C", value: 5 }], "orders", words), "A and C are level at 5");
  assert.equal(leadFinding([items[0]], "orders", words), "All of it is A: 5");
  assert.equal(leadFinding([], "orders", words), "");
  assert.equal(shareFinding([{ label: "A", value: 0 }], "orders", words), "");
});

const orders: Row[] = [
  { decision_id: "a", external_row_id: "CHK-S121", problem: "account_takeover", status: "no_action", at_stake_usd: 10, certainty: 1, sort: "newest" },
  { decision_id: "b", external_row_id: "x-1", problem: "account_takeover", status: "no_action", at_stake_usd: 90, certainty: 0.05, sort: "newest" },
];

test("headlines over a capped list never say how many", () => {
  assert.ok(!/\b2\b/.test(gridOf(orders, words).finding));
  assert.equal(sourceOf(orders, words), "The newest of your stored orders, asked again each time the screen is shown.");
  assert.deepEqual(gridOf(orders, words).lines[0].cells, [{ value: 1 }]);
  assert.deepEqual(spreadOf(orders).bins.map((bin) => bin.value), [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0.5]);
  assert.equal(largestFinding(orders, words), "Order x-1 has the most at stake: $90");
  assert.equal(gridOf([], words).finding, "");
  assert.equal(spreadOf([]).finding, "");
});

test("every kind of rows makes a table with as many cells as columns", () => {
  const kinds: Row[][] = [
    [{ group: "everything else", value: 2, orders: 2, by: "problem", measure: "at_stake_usd" }],
    [{ first: 1, last: 4, value: null, orders: 4, measure: "certainty" }],
    orders,
    [{ name: "ask_model", runs: 3, errors: 0, p50_ms: 4, p95_ms: 9, max_ms: 10 }],
    [{ orders: 3, at_stake_usd: 4, worth_usd: 0, cost_usd: 0, certainty: null, check_ms: 2 }],
  ];
  for (const rows of kinds) {
    const table = tableOf(rows, words);
    assert.ok(table.head.length > 1);
    for (const row of table.rows) assert.equal(row.length, table.head.length);
  }
  assert.deepEqual(tableOf([], words), { head: [], rows: [] });
});

test("a group is named in plain words whatever it is grouped by", () => {
  assert.equal(groupName(words, { group: "everything else", by: "fix" }), "Everything else");
  assert.equal(groupName(words, { group: "no fix", by: "fix" }), "No fix");
  assert.equal(groupName(words, { group: "no_action", by: "status" }), "Fine");
  assert.ok(!groupName(words, { group: "a = 1, b = two", by: "fix" }).includes(" = "));
});

test("fine is no problem, even where it is the largest", () => {
  const rows: Row[] = [
    { group: "fine", value: 900, orders: 120, by: "problem", measure: "at_stake_usd" },
    { group: "stolen_card", value: 100, orders: 4, by: "problem", measure: "at_stake_usd" },
  ];
  assert.deepEqual(withoutFine(rows), [rows[1]]);
  assert.equal(withoutFine([{ group: "fine", by: "column" }]).length, 1);
  assert.equal(gridOf([{ ...orders[0], problem: "fine" }], words).finding, "");
  assert.equal(sourceOf(withoutFine(rows), words, true), "4 stored orders that may go wrong, asked again each time the screen is shown.");
});

test("a tie is said as a tie", () => {
  const five = [{ label: "A", value: 5 }, { label: "B", value: 5 }];
  assert.equal(shareFinding(five, "orders", words), "A and B are level at 50% of all orders");
  assert.match(largestFinding([orders[0], { ...orders[1], at_stake_usd: 10 }], words), /are level at \$10 at stake$/);
  assert.match(spreadOf(orders).finding, /as often 0 to 10% as 90 to 100%$/);
  assert.match(gridOf([orders[0], { ...orders[1], status: "approved" }], words).finding, /2 pairs are level at 50%$/);
});

test("one group with an average is not called all of anything", () => {
  assert.equal(leadFinding([{ label: "A", value: 0.93 }], "certainty", words), "A: 93% certainty");
  assert.equal(leadFinding([{ label: "A", value: 41 }], "check_ms", words), "A: 41 ms check time");
});

test("a ring's parts never share a colour, and the headline names a real group", () => {
  for (const colors of [["series-none", "series-1"], ["series-1", "series-1"], [undefined, undefined]] as const) {
    const groups = [30, 25, 20, 15, 10].map((value, at) => ({ id: `${at}`, label: `G${at}`, value, color: colors[at] }));
    const parts = ringParts(groups);
    assert.equal(parts.length, 3);
    assert.equal(parts[2].color, "series-none");
    assert.equal(new Set(parts.map((part) => part.color)).size, 3, parts.map((part) => part.color).join());
    assert.equal(shareFinding(groups, "orders", words), "G0 is 30% of all orders");
  }
});
