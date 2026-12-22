import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Lever } from "../api/types.ts";
import {
  certainty,
  columnName,
  fixOf,
  outcomeText,
  problemOf,
  reading,
  rowName,
  valueText,
  wordsFor,
  type IndustryWords,
  type TableDetail,
} from "./index.ts";
import * as general from "./general.ts";

const SLUGS = ["fintech_checkout", "clinical_readmission", "cnc_yield_guard", "nebius_gpu_finops", "saas_churn_guard", "supply_chain_tariff"];
type Row = Record<string, string | number | boolean | null>;
interface Template {
  id_column: string;
  target_column: string;
  free_text_column: string;
  pii_columns: string[];
  classes: string[];
  safe_classes: string[];
  class_descriptions: Record<string, string>;
  column_descriptions: Record<string, string>;
  controllable_levers: Lever[];
  anchors: Row[];
  validation: Row[];
  stream: Row[];
  holdout: Row[];
}
const load = (slug: string): Template =>
  JSON.parse(readFileSync(new URL(`../../../../../datasets/templates/generated/${slug}.json`, import.meta.url), "utf8"));
const rowsOf = (data: Template): Row[] => [...data.anchors, ...data.validation, ...data.stream, ...data.holdout];
const columnsOf = (data: Template): string[] => [
  ...new Set([...Object.keys(data.column_descriptions), data.target_column, ...rowsOf(data).flatMap(Object.keys)]),
];
const detailOf = (data: Template): TableDetail => ({
  classes: data.class_descriptions,
  safe_classes: data.safe_classes,
  columns: columnsOf(data).map((name) => ({ name, kind: "categorical" as const })),
  levers: data.controllable_levers,
});

const BANNED = /\b(utili[sz]e\w*|leverag\w*|anomal\w*|velocity|kpis?|vectors?)\b/i;
const JARGON = /\b(ATO|SKU|BNP|eGFR|AKI|COPD|OTP|3DS|SLA|VRAM|RMS|HS|IP|CSM|ARR|API|5xx)\b/;
const PLAIN_AS_STORED = new Set(["customer email", "patient phone", "lives alone", "crypto voucher", "heart failure", "priority air", "rtx pro 6000"]);
const clean = (word: string, stored = "") => {
  assert.ok(word.length > 0, `empty word for ${stored}`);
  assert.doesNotMatch(word, /[_·!]/, word);
  assert.doesNotMatch(word, BANNED, word);
  assert.doesNotMatch(word, JARGON, word);
  const bare = stored.replace(/_/g, " ").toLowerCase();
  // These stored names are already everyday English.
  if (stored.includes("_") && !PLAIN_AS_STORED.has(bare)) assert.notEqual(word.toLowerCase(), bare);
};
const distinct = (names: string[]) => assert.equal(new Set(names).size, names.length, names.join(" / "));

for (const slug of SLUGS) {
  const data = load(slug);
  const words = wordsFor(slug);
  const rows = rowsOf(data);

  test(`${slug}: every class has words`, () => {
    for (const key of data.classes) {
      const problem = words.problems[key];
      assert.ok(problem, key);
      for (const word of [problem.name, problem.short, problem.plain]) clean(word, key);
      assert.ok(problem.name.length <= 34, problem.name);
      assert.ok(problem.short.length <= 16, problem.short);
      // One problem reads as one thing: a chart says the short name, a list the full one.
      assert.ok(problem.name.startsWith(problem.short), `"${problem.name}" must start with its short name "${problem.short}"`);
      assert.doesNotMatch(`${problem.name} ${problem.short}`, /\bmay\b|probably/i);
      assert.equal(problem.safe, data.safe_classes.includes(key), key);
    }
    distinct(Object.values(words.problems).map((problem) => problem.name));
  });

  test(`${slug}: every column and value has words`, () => {
    const free = [data.id_column, data.target_column, data.free_text_column, ...data.pii_columns];
    for (const column of columnsOf(data)) {
      const known = words.columns[column];
      assert.ok(known, column);
      clean(known.name, column);
      assert.ok(known.name.length <= 34, known.name);
    }
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (column === data.target_column) assert.equal(valueText(words, column, value), words.problems[String(value)]?.name);
        // Notes are the data's own words; only stored names must be gone.
        if (column === data.free_text_column) {
          for (const text of [valueText(words, column, value), reading(words, column, value)]) assert.doesNotMatch(text, /_/, text);
        }
        if (free.includes(column)) continue;
        if (typeof value === "string") assert.ok(words.values[column]?.[value], `${column} ${value}`);
        clean(valueText(words, column, value), String(value));
        const sentence = reading(words, column, value);
        clean(sentence, String(value));
        assert.ok(!sentence.includes("{}") && !sentence.includes(": "), `${column} ${value}: ${sentence}`);
      }
    }
    distinct(Object.values(words.columns).map((column) => column.name));
    for (const map of Object.values(words.values)) distinct(Object.values(map));
  });

  test(`${slug}: every fix has words`, () => {
    for (const lever of data.controllable_levers) {
      for (const { value } of lever.options) {
        const fix = words.fixes[lever.column]?.[String(value)];
        assert.ok(fix, `${lever.column} ${value}`);
        for (const word of [fix.name, fix.doing, fix.done]) clean(word);
        // The result repeats the button's verb.
        for (const after of [fix.doing, fix.done]) assert.equal(after.replace(/^Held/, "Hold").slice(0, 2), fix.name.slice(0, 2), after);
        assert.ok(fix.name.length <= 34, fix.name);
      }
    }
    distinct(Object.values(words.fixes).flatMap((options) => Object.values(options).map((fix) => fix.name)));
  });

  test(`${slug}: a copy under another slug gets the same words`, () => {
    assert.deepEqual(wordsFor(`${slug}-a1b2`, detailOf(data)), wordsFor(slug, detailOf(data)));
    assert.equal(wordsFor(`${slug}-a1b2`, detailOf(data)).columns, words.columns);
    const [first, ...rest] = data.classes;
    const swapped = wordsFor(`${slug}-a1b2`, { ...detailOf(data), safe_classes: rest });
    assert.equal(problemOf(swapped, first!).safe, false);
    for (const key of rest) assert.equal(problemOf(swapped, key).safe, true, key);
  });
}

const shop: IndustryWords = wordsFor("fintech_checkout");

test("cells and sentences read as the brief says", () => {
  assert.equal(reading(shop, "ip_billing_distance_km", 4511), "4,511\u00a0km from the card's home address");
  assert.equal(valueText(shop, "ip_billing_distance_km", 4511), "4,511\u00a0km");
  assert.equal(valueText(shop, "sku_category", "digital_gift_card"), "Gift card");
  assert.equal(valueText(shop, "auth_challenge", "none"), "None");
  assert.equal(reading(shop, "cards_attempted_24h", 1), "1 card tried in 24 hours");
  assert.equal(reading(wordsFor("cnc_yield_guard"), "feed_rate_delta_pct", -12), "cutting 12% slower than programmed");
  assert.equal(valueText(wordsFor("saas_churn_guard"), "active_seat_ratio", 0.25), "25%");
  assert.equal(problemOf(shop, "other").name, "Other");
});

test("missing, zero, negative and very large values", () => {
  for (const value of [null, undefined, "", " ", Number.NaN]) {
    assert.equal(valueText(shop, "cart_total_usd", value), "Not recorded");
    assert.equal(reading(shop, "cart_total_usd", value), "order total not recorded");
  }
  assert.equal(valueText(shop, "cart_total_usd", 0), "$0");
  assert.equal(valueText(shop, "cart_total_usd", -5.5), "−$5.50");
  assert.equal(valueText(shop, "cart_total_usd", 1e12), "$1,000,000,000,000");
  assert.equal(valueText(shop, "ip_billing_distance_km", "4511"), "4,511\u00a0km");
  assert.equal(valueText(shop, "cart_total_usd", -0.004), "$0");
  assert.equal(valueText(shop, "cart_total_usd", 15.26), "$15");
});

test("long waits read in hours or days", () => {
  const cases: [number, string][] = [[12, "12\u00a0min"], [119, "119\u00a0min"], [120, "2\u00a0hours"], [2879, "48\u00a0hours"], [2880, "2\u00a0days"], [25878, "18\u00a0days"]];
  for (const [minutes, shown] of cases) assert.equal(valueText(shop, "account_age_mins", minutes), shown);
});

test("loop: any stored name and value fall back to words", () => {
  let seed = 7;
  const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!;
  const part = () => pick(["claim", "fee", "usd", "km", "pct", "24h", "days", "risk", "x", "constructor"]);
  for (let turn = 0; turn < 300; turn += 1) {
    const column = Array.from({ length: 1 + next(3) }, part).join("_");
    const value = pick([null, undefined, "", " ", 0, -1, 1e15, Number.NaN, true, "a_b_c", "HIGH_RISK", "Past_Due", "12", "toString"]);
    const words = wordsFor(column);
    const name = columnName(words, column);
    assert.doesNotMatch(name, /_/, column);
    assert.equal(name.charAt(0), name.charAt(0).toUpperCase(), column);
    for (const text of [valueText(words, column, value), reading(words, column, value), fixOf(words, column, value).name]) {
      assert.ok(text.length > 0, column);
      assert.doesNotMatch(text, /_|undefined|NaN|\[object/, `${column} ${String(value)}: ${text}`);
    }
  }
});

test("certainty edges follow the whole percent", () => {
  const cases: [number, string][] = [
    [0, "may be"], [0.594, "may be"], [0.596, "probably"], [0.6, "probably"], [0.85, "probably"],
    [0.854, "probably"], [0.856, "very likely"], [0.86, "very likely"], [1, "very likely"], [Number.NaN, "may be"],
  ];
  for (const [p, word] of cases) assert.equal(certainty(p), word, String(p));
});

test("row names", () => {
  assert.equal(rowName(shop, "CHK-S121"), "Order 121");
  assert.equal(rowName(shop, "CHK-A001"), "Order 1");
  assert.equal(rowName(shop, "42"), "Order 42");
  assert.equal(rowName(shop, "row-12"), "Order 12");
  assert.equal(rowName(shop, "api-3"), "Order 3");
  assert.equal(rowName(shop, "INV-A100"), "Order INV-A100");
  assert.equal(rowName(shop, "ab-9f3c"), "Order ab-9f3c");
  assert.equal(rowName(shop, ""), "Order");
});

test("personal data is masked and said so", () => {
  assert.equal(valueText(shop, "customer_email", "<email:eab9b0032584>"), "Hidden");
  assert.equal(reading(wordsFor("clinical_readmission"), "patient_phone", "<phone:3327315c9e97>"), "patient phone hidden");
  assert.equal(valueText(shop, "analyst_context_note", "Call <phone:3327315c9e97> first"), "Call hidden first");
});

test("a note says what was done, not which column was set", () => {
  const note = "Auto-routed by rules engine; operator set auth_challenge to sms_otp";
  assert.equal(valueText(shop, "analyst_context_note", note), "Auto-routed by rules engine; sent a text message code");
  assert.equal(reading(shop, "analyst_context_note", note), "note: Auto-routed by rules engine; sent a text message code");
});

test("figures that used to mislead", () => {
  const supply = wordsFor("supply_chain_tariff");
  assert.equal(valueText(supply, "cold_chain_margin_hrs", 139.4), "5.8\u00a0days");
  assert.equal(valueText(supply, "cold_chain_margin_hrs", 60), "2.5\u00a0days");
  assert.equal(reading(supply, "expected_delay_hrs", 1.004), "60\u00a0min of delay expected");
  assert.equal(valueText(supply, "expected_delay_hrs", 0.1), "6\u00a0min");
  assert.equal(reading(shop, "cards_attempted_24h", 1.004), "1 card tried in 24 hours");
  assert.equal(reading(shop, "fulfillment_hold_mins", -15), "hold before sending: −15\u00a0min");
  const words = uploaded(["fee_usd", "rate", "year", "zip", "customer_id", "Status"]);
  assert.equal(valueText(words, "fee_usd", -0.004), "$0");
  assert.equal(valueText(words, "rate", 0.0042), "0.0042");
  assert.equal(valueText(words, "year", 2024), "2024");
  assert.equal(valueText(words, "zip", "02134"), "02134");
  assert.equal(valueText(words, "customer_id", 10482), "10482");
  assert.equal(valueText(words, "Status", "HIGH_RISK"), "High risk");
  assert.equal(valueText(words, "Status", "Past_Due"), "Past due");
  const marked = wordsFor("my_table", { classes: {}, safe_classes: [], columns: [{ name: "ticket", kind: "id" }], levers: [] });
  assert.equal(valueText(marked, "ticket", 10482), "10482");
});

test("uploaded names that would collide stay apart", () => {
  const words = uploaded(["discount_usd", "discount_pct"], ["late_payment_minor", "late_payment_major", "goes_to_collections"]);
  assert.deepEqual(Object.keys(words.columns).map((column) => columnName(words, column)), ["Discount in dollars", "Discount in percent"]);
  assert.deepEqual(Object.values(words.problems).map((problem) => problem.short), ["Payment minor", "Payment major", "Goes to…"]);
  const machine = uploaded([], ["machine_is_running_fine", "machine_is_running_hot"]);
  assert.deepEqual(Object.values(machine.problems).map((problem) => problem.short), ["Running fine", "Running hot"]);
});

test("loop: short names in one table are distinct", () => {
  let seed = 11;
  const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const part = () => ["machine", "is", "running", "fine", "hot", "customer", "left", "price"][next(8)]!;
  for (let turn = 0; turn < 300; turn += 1) {
    const keys = [...new Set(Array.from({ length: 2 + next(5) }, () => Array.from({ length: 1 + next(5) }, part).join("_")))];
    const shorts = Object.values(uploaded([], keys).problems).map((problem) => problem.short);
    distinct(shorts);
  }
});

test("outcomes never claim a fix worked", () => {
  const statuses = ["no_action", "no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined"] as const;
  for (const status of statuses) {
    const { word, tone } = outcomeText(shop, status);
    assert.doesNotMatch(word, /fixed|saved|recovered/i);
    assert.equal(tone, status === "awaiting_approval" ? "warn" : "neutral");
  }
});

const numeric = (name: string) => ({ name, kind: "numeric" as const });
const uploaded = (columns: string[], classes: string[] = []) =>
  wordsFor("my_table", { classes: Object.fromEntries(classes.map((key) => [key, ""])), safe_classes: [], columns: columns.map(numeric), levers: [] });

test("an uploaded table falls back to its own names", () => {
  const words = wordsFor("parking_tickets", {
    classes: { paid_on_time: "", goes_to_collections: "Sent on to a collector." },
    safe_classes: ["paid_on_time"],
    columns: ["fine_usd", "walk_km", "wait_mins", "stay_hours", "age_days", "off_pct", "visits_24h", "taps_1h", "car_colour"].map(numeric),
    levers: [],
  });
  assert.deepEqual(
    Object.keys(words.columns).map((column) => `${columnName(words, column)} ${valueText(words, column, 3)}`),
    ["Fine $3", "Walk 3\u00a0km", "Wait 3\u00a0min", "Stay 3\u00a0hours", "Age 3\u00a0days", "Off 3%", "Visits, last 24 hours 3", "Taps, last hour 3", "Car colour 3"],
  );
  assert.equal(reading(words, "visits_24h", 3), "visits: 3 in the last 24 hours");
  assert.equal(reading(words, "taps_1h", 1), "taps: 1 in the last hour");
  assert.equal(problemOf(words, "paid_on_time").safe, true);
  assert.equal(problemOf(words, "goes_to_collections").plain, "Sent on to a collector.");
  assert.ok(problemOf(words, "goes_to_collections").short.length <= 16);
  assert.equal(valueText(words, "car_colour", "dark_blue"), "Dark blue");
  assert.equal(reading(words, "fine_usd", 80), "fine $80");
  assert.equal(fixOf(words, "car_colour", "red").done, "Changed car colour to Red");
  assert.equal(rowName(words, "7"), "Row 7");
  assert.equal(rowName(words, "007"), "Row 007");
  assert.equal(rowName(words, "INV-A100"), "Row INV-A100");
  assert.equal(wordsFor("constructor").noun.one, "row");
});

test("general words are plain", () => {
  for (const group of Object.values(general)) for (const word of Object.values(group)) clean(word);
});
