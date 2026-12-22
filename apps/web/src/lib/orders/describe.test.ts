import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../labels/index.ts";
import { bestFix, looksOf, orderTitle, orderWhen } from "./describe.ts";

const words = wordsFor("fintech_checkout");

test("an order reads as what it is, its money, its number and its time", () => {
  const order = { masked_payload: { sku_category: "crypto_voucher" }, value_at_risk_usd: 1284, external_row_id: "CHK-S121", created_at: "2026-12-21T18:40:05Z" };
  assert.equal(orderTitle(words, order, [{ name: "sku_category", kind: "categorical" }], []), "Crypto voucher, $1,284");
  assert.equal(orderTitle(words, order, [], []), "Order, $1,284");
  assert.equal(orderWhen(words, order), "Order 121, 18:40 UTC");
});

test("a fine order says so; no fix is nothing", () => {
  const fine = { execution_status: "no_action" as const, predicted_class: "legitimate", class_probabilities: { legitimate: 0.97 } };
  assert.deepEqual([looksOf(words, fine, ["legitimate"]).problem, looksOf(words, fine, ["legitimate"]).share], ["Fine", 0.97]);
  assert.equal(bestFix(words, { executed_action: null, recommended_action: null }), null);
});
