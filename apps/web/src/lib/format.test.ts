import assert from "node:assert/strict";
import { test } from "node:test";
import { compact, compactId, integer, modelShort, ms, pct, usd, usdDelta, utcStamp } from "./format.ts";

test("usd and signed deltas", () => {
  assert.equal(usd(14200), "$14,200");
  assert.equal(usd(-5), "−$5");
  assert.equal(usdDelta(4120), "+$4,120");
  assert.equal(usdDelta(-195), "−$195");
  assert.equal(usdDelta(0), "$0");
  assert.equal(usdDelta(0.2), "$0");
  assert.equal(usdDelta(9845.5, 2), "+$9,845.50");
});

test("percentages, milliseconds, integers", () => {
  assert.equal(pct(0.784), "78%");
  assert.equal(pct(0.1234, 1), "12.3%");
  assert.equal(ms(3.14), "3.1 ms");
  assert.equal(ms(0.04), "0.04 ms");
  assert.equal(ms(0.1), "0.10 ms");
  assert.equal(ms(0), "0.0 ms");
  assert.equal(ms(142.4), "142 ms");
  assert.equal(ms(1500), "1,500 ms");
  assert.equal(integer(5000), "5,000");
  assert.equal(integer(-5000), "−5,000");
});

test("non-finite values render as a dash, never NaN", () => {
  for (const fn of [usd, usdDelta, pct, ms, integer]) assert.equal(fn(Number.NaN), "—");
});

test("compactId", () => {
  assert.equal(compactId("ORD-1042"), "ORD-1042");
  assert.equal(compactId("9f3c1a2e-77aa-4b1c-8d21-0a94f1c5e0aa"), "9f3c1a…0aa");
});

test("modelShort drops the organisation", () => {
  assert.equal(modelShort("nvidia/Nemotron-3.5-Super-VL"), "Nemotron-3.5-Super-VL");
  assert.equal(modelShort("plain"), "plain");
});

test("compact keeps three significant digits and abbreviates thousands", () => {
  assert.equal(compact(21.11), "21.1");
  assert.equal(compact(123.69), "124");
  assert.equal(compact(5.2), "5.2");
  assert.equal(compact(1234567), "1.23M");
  assert.equal(compact(-8.127), "−8.13");
  assert.equal(compact(Number.NaN), "—");
});

test("utcStamp reads a bare API time as UTC and converts an offset", () => {
  assert.equal(utcStamp("2026-12-21T18:40:05.123456"), "21 Dec 2026, 18:40 UTC");
  assert.equal(utcStamp("2026-12-21T18:40:00Z"), "21 Dec 2026, 18:40 UTC");
  assert.equal(utcStamp("2026-01-05T01:02:00+02:00"), "4 Jan 2026, 23:02 UTC");
  assert.equal(utcStamp("nope"), "—");
});
