"use client";

import type { LegendItem, MapDot } from "@/lib/charts";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { DotMap } from "../DotMap";
import { wave } from "./series";
import { sampleWords } from "./words";

const LEGEND: LegendItem[] = [
  { label: "Fine", color: "series-none" },
  { label: "Stolen card", color: "series-1" },
  { label: "Fake accounts", color: "series-2" },
];
const AT = [[20, 30], [75, 70], [70, 20]];
const jitterX = wave(300, 20, 18);
const jitterY = wave(300, 20, 18, 9);
const DOTS: MapDot[] = jitterX.map((dx, i) => ({
  id: `m${i}`,
  x: AT[i % 3][0] + dx - 20 + (i % 7),
  y: AT[i % 3][1] + jitterY[i] - 20 + (i % 11),
  color: LEGEND[i % 3].color,
  hollow: i % 4 === 0,
  label: `Row ${i + 1}`,
}));

export function DotMapSample() {
  return (
    <ChartCard words={sampleWords("The three kinds of order sit apart", "300 orders placed so that alike ones are near each other.", "Only closeness means anything. Filled dots are real, hollow ones are made up.", ["Group", "Rows"], LEGEND.map((item) => [item.label, DOTS.filter((d) => d.color === item.color).length]))} legend={LEGEND}>
      {(size) => <DotMap dots={DOTS} legend={LEGEND} height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
