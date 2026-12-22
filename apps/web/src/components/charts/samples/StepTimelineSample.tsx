"use client";

import type { StepBar } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard } from "../ChartCard";
import { StepTimeline } from "../StepTimeline";
import { sampleWords } from "./words";

const step = (id: string, label: string, startMs: number, durationMs: number, depth: number, more: Partial<StepBar> = {}): StepBar => ({ id, label, startMs, durationMs, depth, color: "series-1", ...more });
const STEPS = [
  step("all", "The whole order", 0, 1840, 0, { color: "series-none" }),
  step("read", "Read the order", 0, 4, 1),
  step("score", "Guess what is wrong", 6, 210, 1, { color: "series-2" }),
  step("price", "Price every fix", 220, 90, 1),
  step("write", "A very long name for a step that nobody could shorten: write the message to the buyer", 320, 1400, 1, { color: "series-5" }),
  step("send", "Send it", 1725, 115, 1, { failed: "the app did not answer" }),
];

export function StepTimelineSample() {
  return (
    <ChartCard words={sampleWords("Writing the message took most of the time", "Each step of one order, when it started and how long it took.", "Time runs left to right. Indented steps are part of the one above.", ["Step", "Took"], STEPS.map((s) => [s.label, formatAs("ms", s.durationMs)]))}>
      {() => <StepTimeline steps={STEPS} totalMs={1840} />}
    </ChartCard>
  );
}
