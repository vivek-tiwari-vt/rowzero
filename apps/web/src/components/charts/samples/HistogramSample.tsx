"use client";

import { CHART_HEIGHT } from "@/lib/charts";
import type { Reference } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Histogram } from "../Histogram";
import { wave } from "./series";
import { sampleWords } from "./words";

const SURE = [2, 3, 5, 6, 9, 14, 22, 31, 44, 38].map((value, i) => ({ label: `${i * 10} to ${i * 10 + 10}`, value }));
const MANY = wave(200, 40, 30).map((value, i) => ({ label: `${i} to ${i + 1}`, value }));

const card = (finding: string, shows: string, bins: { label: string; value: number }[], marker?: Reference) => (
  <ChartCard words={sampleWords(finding, shows, "A taller bar means more orders in that range.", ["Range", "Orders"], bins.map((bin) => [bin.label, formatAs("count", bin.value)]))}>
    {(size) => <Histogram bins={bins} marker={marker} format="count" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
  </ChartCard>
);

export function HistogramSample() {
  return (
    <>
      {card("Most orders are judged with over 70 in 100 certainty", "Number of orders in each band of certainty, out of 100.", SURE, { value: 7.8, label: "Typical, 78" })}
      {card("Hard case: 200 ranges", "Number of orders in each of 200 equal bands.", MANY)}
    </>
  );
}
