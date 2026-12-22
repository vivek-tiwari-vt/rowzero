"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { LadderRow } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { ScoreLadder } from "../ScoreLadder";
import { sampleWords } from "./words";

const ROWS: LadderRow[] = [
  { id: "a", label: "Tree model", value: 78, low: 74, high: 82, isLive: true },
  { id: "b", label: "Table model", value: 86, low: 83, high: 89, isPicked: true },
  { id: "c", label: "A very long name for a model that nobody could shorten", value: 71, low: 55, high: 84, color: "series-2" },
  { id: "d", label: "Guessing", value: 25, low: 25, high: 25, color: "series-none" },
];

const UNMEASURED: (LadderRow & { before?: number })[] = [
  { id: "e", label: "Word counting", value: 62, low: 55, high: 69, before: 40 },
  { id: "f", label: "Written instructions", value: 58, low: NaN, high: NaN },
];

/** With the line for guessing and a row whose range was not measured. */
function GuessSample() {
  return (
    <ChartCard words={sampleWords("Word counting scores 37 points above guessing", "Each way's score out of 100.", "The dashed line is what guessing alone would score.", ["Way", "Score"], UNMEASURED.map((r) => [r.label, r.value]))}>
      {() => <ScoreLadder rows={UNMEASURED} domain={[0, 100]} lines={[{ value: 25, label: "guessing" }]} />}
    </ChartCard>
  );
}

export function ScoreLadderSample() {
  const [rows, setRows] = useState(ROWS);
  return (
    <>
    <ChartCard
      words={sampleWords("The picked model scores 8 points above the live one", "Each model's score out of 100, with its low and high end.", "Further right is better. The thin line runs from the lowest to the highest score it got.", ["Model", "Low", "Score", "High"], rows.map((r) => [r.label, r.low, r.value, r.high]))}
      controls={
        <Button className="self-start" onClick={() => setRows(rows.map((r) => (r.id === "c" ? { ...r, value: r.value > 80 ? 71 : 90 } : r)))}>
          Change a score
        </Button>
      }
    >
      {() => <ScoreLadder rows={rows} domain={[0, 100]} lines={[{ value: 80, label: "Needed to go live" }]} />}
    </ChartCard>
    <GuessSample />
    </>
  );
}
