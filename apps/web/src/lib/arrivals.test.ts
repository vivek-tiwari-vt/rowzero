import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivals } from "./arrivals.ts";
import { atStakeFinding, atStakeShows } from "./findings/atStakeLive.ts";
import { clock } from "./when.ts";

// Every third order has a problem. The live list writes the same order with another status, as after an approval.
const when = (i: number, zone = "Z") => `2026-12-21T14:05:${String(i).padStart(2, "0")}${zone}`;
const stored = (i: number) => ({ decision_id: `${i}`, external_row_id: `o${i}`, created_at: when(i), status: i % 3 ? "no_action" : "awaiting_approval", at_stake_usd: 10 }) as never;
const live = (i: number, usd = 10, zone = "Z") => ({ id: `${i}`, external_row_id: `o${i}`, created_at: when(i, zone), execution_status: i % 3 ? "no_action" : "approved", value_at_risk_usd: usd }) as never;
const all = (decisions: never[]) => arrivals(null, { complete: true, decisions })!;
const ids = (orders: ReturnType<typeof arrivals>) => orders?.map((order) => Number(order.id));
const noun = { one: "order", many: "orders" };

test("each order counts once, in the order they came, and approving one changes nothing", () => {
  const got = arrivals([1, 2, 3, 4].map(stored), { complete: false, decisions: [live(6, 10, ""), live(5), live(3)] });
  assert.deepEqual(ids(got), [1, 2, 3, 4, 5, 6]);
  assert.equal(got!.reduce((sum, order) => sum + order.atStake, 0), 20);
});

test("no total until every order is known", () => {
  assert.equal(arrivals(null, { complete: false, decisions: [live(1)] }), null);
  assert.equal(arrivals([stored(1)], { complete: false, decisions: [] }), null, "the newest 50 are not here yet");
  assert.equal(arrivals([stored(1), stored(2)], { complete: false, decisions: [live(9), live(8)] }), null, "the answer is from before a reset");
});

test("a reset forgets what was stored before it", () => {
  assert.deepEqual(ids(arrivals([1, 3].map(stored), { complete: true, decisions: [] })), []);
  assert.deepEqual(ids(arrivals([1, 3].map(stored), { complete: true, decisions: [live(8), live(7)] })), [7, 8]);
});

test("orders missed while the connection was down are filled in by a newer answer", () => {
  const now = { complete: true, decisions: [live(9), live(4), live(3)] };
  assert.deepEqual(ids(arrivals([stored(3)], now)), [3, 4, 9]);
  assert.deepEqual(ids(arrivals([3, 4, 5, 6, 7, 8].map(stored), now)), [3, 4, 5, 6, 7, 8, 9]);
});

test("the title", () => {
  assert.equal(atStakeFinding([], noun), "Money at stake, as each order comes in");
  assert.equal(atStakeFinding(all([live(3), live(2), live(1)]), noun), "$10 is at stake so far, in 1 of 3 orders");
  assert.equal(atStakeFinding(all([live(1)]), noun), "Nothing is at stake so far, in 1 order");
  assert.equal(atStakeFinding(all([live(3, 0), live(1)]), noun), "$0 is at stake so far, in 1 of 2 orders");
  assert.equal(all([live(3, 9e15)])[0].atStake, 1e12, "bounded as on the server");
});

test("the line under the title says whether it still grows, at about one length", () => {
  const orders = all([live(3)]);
  const said = [
    atStakeShows(orders, noun, { running: true, connection: "open" }),
    atStakeShows(orders, noun, { running: false, connection: "open" }),
    atStakeShows(orders, noun, { running: true, connection: "reconnecting" }),
  ];
  assert.equal(said[1], "Every order that may go wrong, added up. Last one: 21 Dec, 14:05 UTC.");
  assert.equal(new Set(said).size, 3);
  const lengths = said.map((line) => line.length);
  assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 4, `${lengths}`);
  assert.equal(clock(orders[0].at), "14:05:03");
});
