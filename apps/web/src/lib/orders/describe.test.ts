import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../labels/index.ts";
import { bestFix, fixName, looksOf, orderTitle, orderWhen, troubleLine } from "./describe.ts";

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

test("the top of a panel says both chances in one line", () => {
  const risky = { execution_status: "awaiting_approval" as const, predicted_class: "credential_stuffing_ato", class_probabilities: { legitimate: 0.25, credential_stuffing_ato: 0.67 }, p_safe: 0.25 };
  assert.equal(troubleLine(words, risky, ["legitimate"]), "75 in 100 that something is wrong. Most likely “Account break-in by a stranger” (67).");
  const fine = { execution_status: "no_action" as const, predicted_class: "legitimate", class_probabilities: { legitimate: 0.97 }, p_safe: 0.97 };
  assert.equal(troubleLine(words, fine, ["legitimate"]), "3 in 100 that something is wrong. It looks fine.");
  assert.equal(troubleLine(words, { ...fine, p_safe: 0.56 }, ["legitimate"]), "44 in 100 that something is wrong, too little to act on.");
});

test("two changes in one fix read as one sentence", () => {
  const fix = (changes: Record<string, string>) => ({ changes }) as unknown as Parameters<typeof fixName>[1];
  assert.equal(fixName(words, fix({ auth_challenge: "sms_otp" })), "Send a text message code");
  assert.equal(fixName(words, fix({ auth_challenge: "sms_otp", fulfillment_hold_mins: "15" })), "Send a text message code and hold for 15 minutes");
});
