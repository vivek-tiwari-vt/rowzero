"use client";

import { CHART_HEIGHT } from "@/lib/charts";
import type { Format, Series } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { placeMoments } from "@/lib/layout/moments";
import { AreaTrend } from "../AreaTrend";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { days, wave } from "./series";
import { sampleWords } from "./words";

const SAVED: Series = { id: "saved", label: "Expected savings", color: "series-1", values: wave(30, 420, 180) };
const NET: Series = { id: "net", label: "Net result", color: "series-5", values: [-40, -12, null, 0, 26, 61, 38, 74] };
const ONE: Series = { id: "one", label: "Orders", color: "series-1", values: [12] };

const card = (finding: string, shows: string, series: Series, labels: string[], format: Format, reference?: number) => (
  <ChartCard words={sampleWords(finding, shows, "Higher is more. Point at the line to read one day.", ["Day", series.label], labels.map((day, i) => [day, formatAs(format, series.values[i] ?? null)]))}>
    {(size) => <AreaTrend labels={labels} series={series} format={format} reference={reference === undefined ? undefined : { value: reference, label: "Daily target" }} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
  </ChartCard>
);

const RUNNING: Series = { id: "worth", label: "Expected worth so far", color: "series-1", values: wave(200, 90, 60).reduce<number[]>((totals, value) => [...totals, (totals.at(-1) ?? 0) + value], []) };
const NUMBERS = RUNNING.values.map((_, index) => String(index + 1));
const EVENTS = placeMoments(
  [
    { id: "limit", at: 57.5, name: "Limit changed", text: "Sample: the limit for acting alone changed" },
    { id: "stop", at: 199, name: "Stopped", text: "Sample: everything was stopped" },
  ],
  NUMBERS.map((_, index) => index),
);

/** A total that can be read in parts, with sample events pinned above it. */
const readable = (
  <ChartCard words={sampleWords("A sample total that can be read in parts", "Made-up expected worth, one point per order.", "Drag across it to read a part.", ["Order", RUNNING.label], NUMBERS.map((number, i) => [number, formatAs("usd", RUNNING.values[i] ?? null)]))}>
    {(size) => (
      <AreaTrend
        labels={NUMBERS}
        series={RUNNING}
        format="usd"
        height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
        reading={{ kind: "running", step: "order", over: { counts: NUMBERS.map(() => 1), one: "order", many: "orders" }, span: (from, to) => `Orders ${from + 1} to ${to + 1}` }}
        moments={EVENTS}
      />
    )}
  </ChartCard>
);

export function AreaTrendSample() {
  return (
    <>
      {card("Expected savings peaked at $794 on 24 Sep and ended at $502", "Expected savings in US dollars on each day.", SAVED, days(30), "usd", 500)}
      {card("Hard case: losses, a gap and a zero", "Net result in US dollars on each day.", NET, days(8), "usd")}
      {card("Hard case: one value", "Number of orders on each day.", ONE, days(1), "count")}
      {readable}
    </>
  );
}
