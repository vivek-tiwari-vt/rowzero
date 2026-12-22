"use client";

import type { HonestyPoint } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { HonestyLine } from "../HonestyLine";
import { sampleWords } from "./words";

const POINTS: HonestyPoint[] = [
  { said: 0.1, was: 0.06, count: 140 },
  { said: 0.3, was: 0.34, count: 41 },
  { said: 0.5, was: 0.42, count: 12 },
  { said: 0.7, was: null, count: 0 },
  { said: 0.9, was: 0.78, count: 64 },
  { said: 1, was: 1, count: 1 },
];

export function HonestyLineSample() {
  return (
    <ChartCard words={sampleWords("When it says 90, it is right 78 times in 100", "Stated certainty against how often it was right.", "On the dashed line it is perfectly honest. The soft shade is the gap. A larger dot is more orders.", ["Said", "Right", "Orders"], POINTS.map((p) => [formatAs("percent", p.said), formatAs("percent", p.was), p.count]))}>
      {(size) => <HonestyLine points={POINTS} height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
