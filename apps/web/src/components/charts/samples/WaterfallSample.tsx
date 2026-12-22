"use client";

import type { WaterfallStep } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Waterfall } from "../Waterfall";
import { sampleWords } from "./words";

const GAIN: WaterfallStep[] = [
  { id: "saved", label: "Loss avoided", value: 410, kind: "add" },
  { id: "kept", label: "Sale kept", value: 62, kind: "add" },
  { id: "check", label: "Cost of the check", value: 3, kind: "take" },
  { id: "lost", label: "Buyers who give up", value: 118, kind: "take" },
  { id: "worth", label: "Worth", value: 0, kind: "total" },
];

const HARD: WaterfallStep[] = [
  { id: "none", label: "Nothing saved", value: 0, kind: "add" },
  { id: "long", label: "A very long name for a cost that nobody could shorten: staff time spent ringing the buyer twice", value: 240, kind: "take" },
  { id: "total", label: "Worth", value: 0, kind: "total" },
];

const card = (finding: string, steps: WaterfallStep[]) => (
  <ChartCard words={sampleWords(finding, "Expected gain from one fix in US dollars, step by step.", "Each bar starts where the one above ended. Plus adds, minus takes away.", ["Step", "Amount"], steps.map((step) => [step.label, step.kind === "total" ? "total" : formatAs("usd", step.value)]))}>
    {(size) => <Waterfall steps={steps} format="usd" height={size === "full" ? FULL_HEIGHT : undefined} />}
  </ChartCard>
);

export function WaterfallSample() {
  return (
    <>
      {card("The face check is worth about $351", GAIN)}
      {card("Hard case: below zero, with a zero step", HARD)}
    </>
  );
}
