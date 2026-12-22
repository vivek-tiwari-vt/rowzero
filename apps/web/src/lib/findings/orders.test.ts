import assert from "node:assert/strict";
import { test } from "node:test";
import { riskFinding, troubleFinding } from "./orders.ts";

const noun = { one: "order", many: "orders" };

test("risk: empty, none, one and many", () => {
  assert.equal(riskFinding([], noun), "No orders yet");
  assert.equal(riskFinding([{ chance_bad: 0.5, at_stake_usd: 9 }], noun), "None of 1 order is more likely to go wrong than not");
  assert.equal(riskFinding([{ chance_bad: 0.9, at_stake_usd: 0 }, { chance_bad: 0.1, at_stake_usd: 5 }], noun), "1 of 2 orders is more likely to go wrong than not, with $0 at stake");
});

test("trouble: empty, zeros, one, ties and a clear first", () => {
  assert.equal(troubleFinding([], noun), "Nothing has looked wrong so far");
  assert.equal(troubleFinding([{ name: "a", orders: 0 }], noun), "Nothing has looked wrong so far");
  assert.equal(troubleFinding([{ name: "a", orders: 1 }], noun), "All trouble so far is “a”, 1 order");
  assert.equal(troubleFinding([{ name: "a", orders: 2 }, { name: "b", orders: 2 }], noun), "“a” and “b” are the commonest, 2 orders each");
  assert.equal(troubleFinding(["a", "b", "c"].map((name) => ({ name, orders: 3 })), noun), "3 kinds of trouble are equally common, 3 orders each");
  assert.equal(troubleFinding([{ name: "a", orders: 5 }, { name: "b", orders: 2 }], noun), "“a” is the commonest trouble, 5 orders");
});

test("a title over chosen orders says so", () => {
  assert.equal(troubleFinding([], noun, 5), "Nothing looks wrong among the 5 orders chosen");
  assert.equal(troubleFinding([{ name: "a", orders: 2 }], noun, 3), "Among the 3 orders chosen, all trouble is “a”, 2 orders");
});
