"use client";

import type { ColorKey } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { SplitBar, type SplitRow } from "../SplitBar";
import { sampleWords } from "./words";

const PARTS: { label: string; color: ColorKey }[] = [
  { label: "Starts by itself", color: "series-1" },
  { label: "Asks a person", color: "series-2" },
  { label: "Only noted", color: "series-5" },
];
const row = (label: string, ...values: number[]): SplitRow => ({ id: label, label, parts: PARTS.map((part, i) => ({ ...part, value: values[i] })) });
const ROWS = [row("Now", 4, 39, 2), row("With this rule", 13, 30, 2)];

export function SplitBarSample() {
  return (
    <ChartCard words={sampleWords("9 orders would start by themselves", "Past orders without and with one rule.", "Compare the two bars.", ["", ...PARTS.map((p) => p.label)], ROWS.map((r) => [r.label, ...r.parts.map((p) => p.value)]))} legend={PARTS}>
      {() => <SplitBar rows={ROWS} />}
    </ChartCard>
  );
}
