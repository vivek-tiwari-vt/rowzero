"use client";

import { ChartCard } from "../ChartCard";
import { SpanRows } from "../SpanRows";
import { SpendBar } from "../SpendBar";
import { sampleWords } from "./words";

const PARTS = [
  { id: "ready", label: "Getting the machine ready", low: 0.14, high: 0.56 },
  { id: "training", label: "Training", low: 0.06, high: 0.62 },
  { id: "disk", label: "Disk", low: 0.01, high: 0.01 },
];

/** The two money charts of "Train your own AI". */
export function SpendSample() {
  return (
    <>
      <ChartCard words={sampleWords("Training is the largest part, up to $0.62", "What each part could cost.", "Each box runs from the low to the high amount.", ["Part", "Low", "High"], PARTS.map((p) => [p.label, p.low, p.high]))}>
        {() => <SpanRows rows={PARTS} />}
      </ChartCard>
      <ChartCard height={96} words={sampleWords("It has used $0.42 of the $1.30 you allowed", "Money used against the limit.", "The bar fills as money is spent. The dark line is the limit.", ["So far", "Limit"], [[0.42, 1.3]])}>
        {() => <SpendBar label="Training" used={0.42} limit={1.3} expected={{ low: 0.61, high: 1.22 }} />}
      </ChartCard>
    </>
  );
}
