"use client";

import { CHART_HEIGHT } from "@/lib/charts";
import type { Format, Series } from "@/lib/charts";
import { formatAs } from "@/lib/format";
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

export function AreaTrendSample() {
  return (
    <>
      {card("Expected savings peaked at $794 on 24 Sep and ended at $502", "Expected savings in US dollars on each day.", SAVED, days(30), "usd", 500)}
      {card("Hard case: losses, a gap and a zero", "Net result in US dollars on each day.", NET, days(8), "usd")}
      {card("Hard case: one value", "Number of orders on each day.", ONE, days(1), "count")}
    </>
  );
}
