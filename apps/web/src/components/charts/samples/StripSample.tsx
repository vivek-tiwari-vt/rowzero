"use client";

import type { StripMark } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { Strip } from "../Strip";
import { sampleWords } from "./words";
import { wave } from "./series";

const MARKS: StripMark[] = [
  ...wave(60, 300, 260).map((value, i) => ({ id: `o${i}`, label: `Order ${i + 1}`, value })),
  { id: "this", label: "This order", value: 4511, emphasis: true },
];

export function StripSample() {
  return (
    <ChartCard words={sampleWords("This order is far beyond the usual distance", "Kilometres from home for this order and 60 others.", "Each tick is an order. The dot is this one. The dashed line is where the usual range ends.", ["Order", "Kilometres"], MARKS.map((mark) => [mark.label, mark.value]))}>
      {() => <Strip marks={MARKS} domain={[0, 4600]} line={{ value: 900, label: "Usual up to 900" }} zones={["Near home", "Far away"]} />}
    </ChartCard>
  );
}
