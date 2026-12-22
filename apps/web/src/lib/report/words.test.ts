import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../labels/index.ts";
import { cellWords, failureWords, headingOf, modelName, parseBrief, photoWords, questionOf, rejectedReason } from "./words.ts";

const brief = { headline: "h", root_cause_synthesis: "r", narrative_withheld: false, model: "m", verified_metrics: [], ledger: [], rejected_metrics: [], ungrounded_numbers: [] };

test("a stored report counts only with everything the screen reads", () => {
  assert.equal(parseBrief(brief)?.headline, "h");
  assert.equal(parseBrief(null), null);
  assert.equal(parseBrief({ headline: "h" }), null);
  assert.equal(parseBrief({ ...brief, ledger: "x" }), null);
  assert.equal(parseBrief({ ...brief, verified_metrics: [{ label: "a", formatted_value: "1" }] }), null);
});

test("no technical word of the server reaches a visitor", () => {
  const said = [
    rejectedReason("No query with this hash ran in this session."),
    rejectedReason("The value does not appear in that query's result."),
    rejectedReason("anything with a hash"),
    ...[0, 404, 429, 500, 502, 503].map((status) => failureWords({ status, detail: "Token Factory, see .env", retryAfterS: null })),
  ];
  for (const words of said) assert.doesNotMatch(words, /forensic|ledger|grounded|hash|token|\.env/i);
  assert.match(failureWords({ status: 429, detail: "", retryAfterS: 30 }), /30 s/);
});

test("cells, model and photo", () => {
  assert.equal(modelName("nvidia/nemotron-3-5-super-vl"), "NVIDIA Nemotron 3.5 Super VL");
  assert.equal(modelName("nvidia/Nemotron-3_5-Super-VL"), "NVIDIA Nemotron 3.5 Super VL");
  assert.match(photoWords("evidence/cnc_yield_guard_LOT-S122_be.png"), /spindle/);
  assert.equal(photoWords("evidence/other.png"), "a picture attached to it");
});

test("a query in plain words", () => {
  const words = wordsFor("fintech_checkout");
  assert.equal(questionOf(words, " share of card_testing orders "), "Share of card testing orders");
  assert.equal(questionOf(words, "  "), "A look through the data");
  assert.equal(questionOf(words, "average p_safe by predicted_class"), "Average chance it goes well by problem");
  assert.equal(questionOf(words, "count of is_ood rows"), "Count of looks unusual rows");
  assert.equal(questionOf(words, "avg value_at_risk_usd"), "Avg at stake");
  assert.equal(headingOf(words, "p_safe"), "Chance it goes well");
  assert.equal(headingOf(words, "count_star()"), "Result");
  assert.doesNotMatch(headingOf(words, "cart_total_usd") + headingOf(words, "some_new_thing"), /_/);
});

test("a cell reads as the rest of the app does", () => {
  const words = wordsFor("fintech_checkout");
  const said = (column: string, cell: unknown) => cellWords(words, column, cell);
  assert.equal(said("external_row_id", "ch_3NxYz_01"), "ch_3NxYz_01");
  assert.equal(said("n", "mail <email:1a2b3c4d5e6f> twice"), "mail hidden twice");
  assert.equal(said("n", "<email:1a2b3c4d5e6f>"), "Hidden");
  assert.equal(said("n", null), "Not recorded");
  assert.equal(said("sum(cart_total_usd)", 1285.5), said("cart_total_usd", 1285.5));
  assert.equal(said("count(cart_total_usd)", 7), "7");
  assert.equal(said("n", -5.2), "\u22125.2");
  assert.equal(said("n", 0.000012), "0.000012");
  assert.equal(said("value_at_risk_usd", 1284.5), "$1,284.50");
  assert.equal(said("p_safe", 0.0912), "9.12%");
  assert.equal(said("execution_status", "awaiting_approval"), "Needs you");
  assert.equal(said("execution_status", "brand_new"), "Brand new");
  assert.equal(said("decided_at", "2026-12-22T09:14:33.123456+00:00"), "22 Dec 2026, 09:14 UTC");
});
