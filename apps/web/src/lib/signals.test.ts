import assert from "node:assert/strict";
import { test } from "node:test";
import type { SchemaProfile } from "./api/types.ts";
import { fitSignals, pickSignals, plainValue, splitColumns } from "./signals.ts";

const col = (name: string, kind: SchemaProfile["columns"][number]["kind"], extra = {}) =>
  ({ name, kind, null_rate: 0, cardinality: 1, pii_masked: false, lever_candidate: false, description: "", ...extra }) as SchemaProfile["columns"][number];
const profile = {
  columns: [
    col("event_id", "id"),
    col("cart_total_usd", "numeric"),
    col("account_tier", "categorical"),
    col("auth_challenge", "categorical"),
    col("customer_email", "free_text", { pii_kind: "email", pii_masked: true }),
    col("analyst_note", "free_text"),
    col("cards_attempted", "numeric"),
  ],
};
const payload = { event_id: "A1", cart_total_usd: 1236.5, account_tier: "free", auth_challenge: "none", customer_email: "x", analyst_note: "long", cards_attempted: 9 };

test("signals: value at risk, then levers, then schema order; never id, free text or masked fields", () => {
  const picked = pickSignals(payload, profile, [{ column: "auth_challenge" }], "cart_total_usd", 3);
  assert.deepEqual(picked.map((s) => s.name), ["cart_total_usd", "auth_challenge", "account_tier"]);
  assert.equal(picked[0]?.value, "1,236.5");
});

test("signals skip empty values and respect the cap", () => {
  const sparse = { ...payload, auth_challenge: null };
  assert.deepEqual(pickSignals(sparse, profile, [{ column: "auth_challenge" }], "cart_total_usd", 2).map((s) => s.name), ["cart_total_usd", "account_tier"]);
});

test("plainValue groups numbers and keeps strings", () => {
  assert.equal(plainValue(1234567.891), "1,234,567.89");
  assert.equal(plainValue("abc"), "abc");
});

test("splitColumns marks column names, with or without @", () => {
  const parts = splitColumns("Flag when @ip_distance exceeds 350 and cards >= 3", ["ip_distance", "cards"]);
  assert.deepEqual(parts.filter((p) => p.column).map((p) => p.text), ["@ip_distance", "cards"]);
  assert.equal(parts.map((p) => p.text).join(""), "Flag when @ip_distance exceeds 350 and cards >= 3");
  assert.deepEqual(splitColumns("plain", []), [{ text: "plain", column: false }]);
  assert.equal(splitColumns("xip_distance", ["ip_distance"]).some((p) => p.column), false);
});

test("columns named in the policy text come first, in the order the text names them", () => {
  const picked = pickSignals(payload, profile, [{ column: "auth_challenge" }], "cart_total_usd", 3, "Flag when cards_attempted is high and account_tier is free");
  assert.deepEqual(picked.map((s) => s.name), ["cards_attempted", "account_tier", "cart_total_usd"]);
  assert.deepEqual(pickSignals(payload, profile, [], "cart_total_usd", 1, "xcart_total_usd2").map((s) => s.name), ["cart_total_usd"]);
});

test("fitSignals keeps earlier pairs whole and lets one more in with a truncated key", () => {
  const s = [{ name: "cart_total_usd", value: "1,236.5" }, { name: "account_tier", value: "free" }, { name: "auth_challenge", value: "none" }];
  assert.equal(fitSignals(s, 0).length, 3);
  assert.equal(fitSignals(s, 400).length, 3);
  assert.equal(fitSignals(s, 220).length, 2);
  assert.equal(fitSignals(s, 100).length, 1);
  assert.equal(fitSignals(s, 20).length, 0);
});
