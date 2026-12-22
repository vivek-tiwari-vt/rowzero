"use client";

import type { SlopeRow } from "@/lib/charts";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Slope } from "../Slope";
import { sampleWords } from "./words";

const ROWS: SlopeRow[] = [
  { id: "stolen", label: "Stolen card", before: 71, after: 88 },
  { id: "borrowed", label: "Borrowed account", before: 70, after: 72, color: "series-2" },
  { id: "fake", label: "Fake accounts", before: 69, after: 51, color: "series-3" },
  { id: "new", label: "A very long name for a problem nobody could shorten", before: 70, after: 70, color: "series-4" },
  { id: "unknown", label: "New kind", before: null, after: 40, color: "series-5" },
];

export function SlopeSample() {
  return (
    <>
    <ChartCard
      words={sampleWords("The new model is better at stolen cards and worse at fake accounts", "Score out of 100 for each problem, live model against the new one.", "A line going up got better. The change is also written at its right end.", ["Problem", "Live", "New"], ROWS.map((row) => [row.label, row.before, row.after]))}
    >
      {(size) => <Slope rows={ROWS} beforeLabel="Live" afterLabel="New" format="score" height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
    <ChartCard words={sampleWords("Hard case: one row", "A single line.", "A line going up got better.", ["Problem", "Live", "New"], [["Stolen card", 0, 0]])}>
      {() => <Slope rows={[{ id: "one", label: "Stolen card", before: 0, after: 0 }]} beforeLabel="Live" afterLabel="New" />}
    </ChartCard>
    <ChartCard words={sampleWords("Hard case: nothing to compare", "The empty state.", "There is nothing to read yet.", ["Problem", "Live", "New"], [])} empty="Lines appear when a new model has sat its exam.">
      {() => null}
    </ChartCard>
    </>
  );
}
