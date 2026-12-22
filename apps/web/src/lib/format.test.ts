import assert from "node:assert/strict";
import { test } from "node:test";
import type { Format } from "./charts.ts";
import { niceScale } from "./scale.ts";
import { compact, compactId, formatAs, formatTicks, integer, modelShort, ms, pct, tileFigure, usd, usdDelta, utcStamp } from "./format.ts";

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

test("formatAs writes every format, and null as not measured", () => {
  const written = (["usd", "usd_change", "count", "percent", "ms", "score", "decimal", "hours"] as const).map((format) => formatAs(format, 12));
  assert.deepEqual(written, ["$12", "+$12", "12", "1200%", "12 ms", "12", "12", "12 h"]);
  assert.equal(formatAs("percent", 0.57), "57%");
  assert.equal(formatAs("usd", 0.52), "$0.52");
  assert.equal(formatAs("usd", null), "not measured");
  assert.equal(formatAs("count", Number.NaN), "not measured");
});

test("loop: tick texts of one axis say their own value, so they are distinct and evenly spaced, in every format", () => {
  let seed = 3;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const formats: Format[] = ["usd", "usd_change", "count", "percent", "ms", "score", "decimal", "hours"];
  for (let run = 0; run < 4000; run += 1) {
    const format = formats[run % formats.length];
    const size = 10 ** (random() * 7 - 3);
    const base = (random() * 2 - (run % 3 === 0 ? 1 : 0)) * size;
    const values = [base, base + random() * size * (run % 5 === 0 ? 0.01 : 1)];
    const { ticks } = niceScale(values, { whole: format === "count" || format === "score" });
    const texts = formatTicks(format, ticks);
    const step = ticks[1] - ticks[0];
    texts.forEach((text, index) => {
      const read = Number(text.replace(/[$,%+]| ms| h/g, "").replace("−", "-")) / (format === "percent" ? 100 : 1);
      assert.ok(Math.abs(read - ticks[index]) < step * 1e-6, `${format} ${ticks} -> ${texts}`);
    });
    assert.equal(new Set(texts).size, texts.length, `${format} ${ticks} -> ${texts}`);
  }
  assert.deepEqual(formatTicks("percent", [0.91, 0.9125, 0.915]), ["91.00%", "91.25%", "91.50%"]);
  assert.deepEqual(formatTicks("usd", [100, 102.5, 105]), ["$100.00", "$102.50", "$105.00"]);
});

test("a chance is written out of 100, on an axis too", () => {
  assert.equal(formatAs("chance", 0.666), "67 in 100");
  assert.deepEqual(formatTicks("chance", [0, 0.5, 1]), ["0", "50", "100"]);
});

test("money in a tile is short from a million, and nothing else changes", () => {
  assert.equal(tileFigure("usd", 999_999), "$999,999");
  assert.equal(tileFigure("usd", 12_345_678), "$12.3M");
  assert.equal(tileFigure("usd", -1_000_000), "−$1M");
  assert.equal(tileFigure("usd_change", 2_500_000), "+$2.5M");
  assert.equal(tileFigure("count", 12_345_678), "12,345,678");
  assert.equal(tileFigure("usd", null), "not measured");
});
