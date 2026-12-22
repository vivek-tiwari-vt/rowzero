"use client";

import { CHART_HEIGHT } from "@/lib/charts";
import type { Series } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { StackedAreas } from "../StackedAreas";
import { days, wave } from "./series";
import { sampleWords } from "./words";

const LABELS = days(20);
const OUTCOMES: Series[] = [
  { id: "started", label: "Started", color: "series-1", values: wave(20, 14, 5) },
  { id: "waiting", label: "Waiting", color: "series-2", values: wave(20, 8, 3, 5) },
  { id: "none", label: "No fix", color: "series-4", values: wave(20, 6, 2, 9) },
  { id: "noted", label: "Noted", color: "series-5", values: wave(20, 5, 2, 13) },
];

export function StackedAreasSample() {
  return (
    <ChartCard words={sampleWords("A fix started by itself for more risky orders than any other outcome", "Number of risky orders on each day, split by what happened to them.", "The full height is every risky order. Each colour is one outcome.", ["Day", ...OUTCOMES.map((one) => one.label)], LABELS.map((day, i) => [day, ...OUTCOMES.map((one) => formatAs("count", one.values[i] ?? null))]))}>
      {(size) => <StackedAreas labels={LABELS} series={OUTCOMES} format="count" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
    </ChartCard>
  );
}
