"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { ScoreLadder } from "@/components/charts/ScoreLadder";
import { Slope } from "@/components/charts/Slope";
import { SplitBar } from "@/components/charts/SplitBar";
import type { ChartWords, ColorKey } from "@/lib/charts";
import type { StepChart } from "@/lib/workflows/facts";

const COLOURS: readonly ColorKey[] = ["series-1", "series-2", "series-3"];

const HOW: Record<StepChart["type"], { shows: string; howToRead: string }> = {
  split: { shows: "Every row it found, cut by where it came from.", howToRead: "The whole bar is all the rows; each colour is one origin." },
  ladder: { shows: "Scores out of 100 in the checks, best first.", howToRead: "Further right is better. The one picked says so." },
  slope: { shows: "Final exam scores out of 100 on rows neither model learned from.", howToRead: "A line going up means the new model did better." },
  bars: { shows: "What the chosen fixes cost and what they are expected to save.", howToRead: "The longer the worth beside the cost, the better the money is spent." },
};

function wordsOf(chart: StepChart): ChartWords {
  const table =
    chart.type === "split"
      ? { head: ["From", "Rows"], rows: chart.parts.map((p) => [p.label, p.value]) }
      : chart.type === "slope"
        ? { head: ["Job", "Live model", "New"], rows: chart.rows.map((r) => [r.label, r.before, r.after]) }
        : { head: ["Name", "Value"], rows: chart.rows.map((r) => [r.label, r.value]) };
  return { finding: chart.finding, ...HOW[chart.type], source: "Figures this step of the run reported.", table };
}

/** The one chart a step's figures make. */
export function StepFigure({ chart }: { chart: StepChart }) {
  const parts = chart.type === "split" ? chart.parts.map((part, i) => ({ ...part, color: COLOURS[i % COLOURS.length] })) : [];
  return (
    <ChartCard words={wordsOf(chart)} height={160} legend={chart.type === "split" ? parts.map((p) => ({ label: `${p.label}, ${p.value}`, color: p.color })) : undefined}>
      {() =>
        chart.type === "split" ? (
          <SplitBar rows={[{ id: "rows", label: "Rows to learn from", parts }]} />
        ) : chart.type === "ladder" ? (
          <ScoreLadder rows={chart.rows} domain={[0, 100]} />
        ) : chart.type === "slope" ? (
          <Slope rows={chart.rows} beforeLabel="Live model" afterLabel="New" format="score" />
        ) : (
          <BarRows rows={chart.rows} format="usd" />
        )
      }
    </ChartCard>
  );
}
