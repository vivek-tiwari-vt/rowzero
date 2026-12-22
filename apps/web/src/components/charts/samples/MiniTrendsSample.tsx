"use client";

import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { MiniTrends } from "../MiniTrends";
import { days, wave } from "./series";
import { sampleWords } from "./words";

const ROWS = (
  [
    ["card", "Stolen card buying gift cards", "series-1", wave(20, 30, 14)],
    ["account", "Someone else's account", "series-2", wave(20, 18, 8, 6)],
    ["farm", "Fake accounts farming a discount", "series-3", wave(20, 6, 4, 11)],
    ["bulk", "Genuine bulk order", "series-5", Array.from({ length: 20 }, (_, i) => (i === 7 || i === 8 ? null : 0))],
  ] as const
).map(([id, label, color, values]) => ({ id, label, color, values, last: values[values.length - 1] }));

const LABELS = days(20);

export function MiniTrendsSample() {
  return (
    <ChartCard
      words={sampleWords(
        "Stolen cards buying gift cards were seen most over these 20 days",
        "Number of times each problem was seen on each of 20 days.",
        "All lines share one scale, so a higher line really is more.",
        ["Day", ...ROWS.map((row) => row.label)],
        LABELS.map((day, i) => [day, ...ROWS.map((row) => formatAs("count", row.values[i] ?? null))]),
      )}
    >
      {(size) => <MiniTrends labels={LABELS} rows={ROWS} format="count" height={size === "full" ? FULL_HEIGHT : undefined} onPick={() => undefined} />}
    </ChartCard>
  );
}
