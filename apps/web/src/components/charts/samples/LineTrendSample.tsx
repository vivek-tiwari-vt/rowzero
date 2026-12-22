"use client";

import { CHART_HEIGHT } from "@/lib/charts";
import type { Series } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import type { Range } from "@/lib/trendLayout";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { LineTrend } from "../LineTrend";
import { days, wave } from "./series";
import { sampleWords } from "./words";

const TOOLS: Series[] = [
  { id: "rowzero", label: "RowZero", color: "series-1", values: [48, 66, 78, 88] },
  { id: "xgboost", label: "XGBoost", color: "series-4", values: [26, 51, 72, 89], dashed: true },
];

const TIMES: Series[] = [{ id: "ms", label: "Response time", color: "series-5", values: wave(200, 180, 40) }];
const BAND: Range = { label: "Usual range", low: wave(200, 120, 30), high: wave(200, 250, 50) };

const FIVE: Series[] = (["series-1", "series-2", "series-3", "series-4", "series-5"] as const).map((color, i) => ({ id: color, label: `Very long name of branch number ${i + 1}`, color, values: wave(12, 20 + i * 2, 8, i * 4) }));

const card = (finding: string, shows: string, name: string, series: Series[], labels: string[], format: "score" | "ms" | "count", range?: Range) => (
  <ChartCard
    words={sampleWords(
      finding,
      shows,
      `Higher lines are bigger figures. Point anywhere to read every line there.${range ? " The soft band is the usual range, low to high." : ""}`,
      [name, ...series.map((one) => one.label), ...(range ? ["Usual low", "Usual high"] : [])],
      labels.map((label, i) => [label, ...[...series.map((one) => one.values), ...(range ? [range.low, range.high] : [])].map((values) => formatAs(format, values[i] ?? null))]),
    )}
  >
    {(size) => <LineTrend labels={labels} series={series} format={format} range={range} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} onPick={format === "score" ? () => undefined : undefined} />}
  </ChartCard>
);

export function LineTrendSample() {
  return (
    <>
      {card("With 8 examples RowZero scores 66 and XGBoost 51", "Score out of 100 for each tool after learning from 4 to 32 examples.", "Examples", TOOLS, ["4 examples", "8 examples", "16 examples", "32 examples"], "score")}
      {card("Hard case: 200 values with a usual range", "Response time in milliseconds for each of 200 orders.", "Order", TIMES, days(200).map((_, i) => `Order ${i + 1}`), "ms", BAND)}
      {card("Hard case: five series with long names", "Number of orders at each of five branches on each day.", "Day", FIVE, days(12), "count")}
    </>
  );
}
