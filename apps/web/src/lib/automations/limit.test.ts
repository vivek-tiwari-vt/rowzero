import assert from "node:assert/strict";
import type { OrderPoint } from "../api/types.ts";
import { CEILING_USD, fixOrders, limitFigures, modeSentence, primaryOf, sliderMax, titleFor, weekWords, type FixOrder } from "./limit.ts";

let seed = 11;
const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;

// As `decide` with no rule holding, watching and stop off, mode autonomous.
const decides = (cost: number, limit: number) => (cost <= Math.min(limit, CEILING_USD) ? "auto_executed" : "awaiting_approval");

for (let run = 0; run < 300; run += 1) {
  const orders: FixOrder[] = Array.from({ length: random(30) }, (_, i) => ({ id: `${i}`, cost: random(700), worth: random(900), status: "approved", at: 0 }));
  const limit = random(800);
  const figures = limitFigures(orders, limit);
  const started = orders.filter((o) => decides(o.cost, limit) === "auto_executed");
  assert.equal(figures.started, started.length);
  assert.equal(figures.cost, started.reduce((sum, o) => sum + o.cost, 0));
  assert.equal(figures.worth, started.reduce((sum, o) => sum + o.worth, 0));
  assert.ok(limitFigures(orders, limit + 1).started >= figures.started);
  const max = sliderMax(orders, Math.min(limit, CEILING_USD));
  assert.ok(max <= CEILING_USD && max >= Math.min(limit, CEILING_USD));
}

const noun = { one: "order", many: "orders", id: "Order" };
const patients = { one: "patient", many: "patients", id: "Patient" };

const point = (status: OrderPoint["status"], cost: number | null): OrderPoint => ({ decision_id: status, external_row_id: "r", created_at: "2026-12-20T10:00:00Z", problem: "p", status, chance_bad: 1, certainty: 1, unusual_score: 0, at_stake_usd: 1, cost_usd: cost, worth_usd: 5, check_ms: 1 });
const orders = fixOrders([point("auto_executed", 10), point("awaiting_approval", 90), point("no_action", null), point("no_viable_action", 3)]);
assert.equal(orders.length, 2);
assert.equal(modeSentence("autonomous", 40, orders, noun), "At $40 it would have started 1 of 2, costing $10, expected to be worth $5 in all.");
assert.match(modeSentence("copilot", 40, orders, noun), /all 2/);
assert.match(modeSentence("shadow", 40, orders, noun), /none/);
assert.match(modeSentence("shadow", 40, [], noun), /nothing to compare/);

assert.equal(modeSentence("copilot", 40, orders.slice(0, 1), patients), "It would have asked you about the one patient with a fix.");
assert.equal(modeSentence("shadow", 40, [], patients), "No patient has needed a fix yet, so there is nothing to compare.");

const base = { isStopped: false, mode: "autonomous" as const, limit: 25, orders, now: Date.parse("2026-12-21T00:00:00Z"), hasStartRules: false, noun };
assert.equal(titleFor(base), "It starts fixes up to $25 by itself.");
assert.equal(weekWords(base), "In the last 7 days it started 1 of 2 alone.");
assert.equal(weekWords({ ...base, now: Date.parse("2027-02-01T00:00:00Z"), noun: patients }), "No patient needed a fix in the last 7 days.");
assert.equal(weekWords({ ...base, orders: null }), "");
assert.equal(weekWords({ ...base, mode: "copilot" }), null);
assert.equal(titleFor({ ...base, mode: "copilot" }), "It asks you before it starts any fix.");
assert.match(titleFor({ ...base, mode: "shadow" }), /only watches/);
assert.match(titleFor({ ...base, isStopped: true }), /stopped/);

assert.equal(primaryOf({ isWriting: true, hasQuestion: true, isChanged: true }), "rule");
assert.equal(primaryOf({ isWriting: false, hasQuestion: true, isChanged: true }), "question");
assert.equal(primaryOf({ isWriting: false, hasQuestion: false, isChanged: true }), "limit");
assert.equal(primaryOf({ isWriting: false, hasQuestion: false, isChanged: false }), null);
