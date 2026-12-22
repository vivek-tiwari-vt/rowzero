"use client";

import { useState, type ReactNode } from "react";
import { CHART_HEIGHT } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { DotMap } from "../DotMap";
import { EventStrip } from "../EventStrip";
import { Flow } from "../Flow";
import { FlowGraph } from "../FlowGraph";
import { HonestyLine } from "../HonestyLine";
import { LimitDots } from "../LimitDots";
import { ScoreLadder } from "../ScoreLadder";
import { ShapePair } from "../ShapePair";
import { Slope } from "../Slope";
import { SplitBar } from "../SplitBar";
import { StepTimeline } from "../StepTimeline";
import { Strip } from "../Strip";
import { Treemap } from "../Treemap";
import { UptimeBars } from "../UptimeBars";
import { sampleWords } from "./words";

const LONG = "A very long name that nobody could ever manage to shorten, whatever they tried";
const AT = Date.UTC(2026, 11, 21, 10, 0);

const hard = (finding: string, chart: ReactNode) => (
  <ChartCard words={sampleWords(`Hard case: ${finding}`, "Made to break.", "Nothing should run out of the card.", ["Case"], [[finding]])}>{() => chart}</ChartCard>
);

/** What the friendly samples cannot show: one item, missing values, very long names, uneven rows. */
export function HardCases() {
  const [limit, setLimit] = useState(0);
  return (
    <>
      <ChartCard words={sampleWords("Hard case: empty", "No data yet.", "Nothing to read.", ["Case"], [])} empty="Marks appear once there are orders.">
        {() => null}
      </ChartCard>
      {hard("long names before and after", <Slope rows={[{ id: "a", label: "Card", before: 40, after: 60 }]} beforeLabel="Before your correction" afterLabel="After your correction" format="score" />)}
      {hard("a long name on a strip", <Strip marks={[{ id: "a", label: LONG, value: 5, emphasis: true }]} domain={[0, 10]} line={{ value: 9, label: LONG }} />)}
      {hard("one dot, one long group name", <DotMap dots={[{ id: "a", x: 1, y: 1, color: "series-1", label: LONG }]} legend={[{ label: LONG, color: "series-1" }]} height={CHART_HEIGHT.low} />)}
      {hard("four stages", <Flow nodes={["All orders", "Face check", "Asked you", "Released"].map((label, stage) => ({ id: label, label, stage, color: "series-1" }))} edges={[{ source: "All orders", target: "Face check", value: 41200 }, { source: "Face check", target: "Asked you", value: 41200 }, { source: "Asked you", target: "Released", value: 2 }]} format="usd" />)}
      {hard("one fix, limit at zero", <LimitDots dots={[{ id: "a", cost: 5, worth: -100, label: LONG }]} limit={limit} onLimit={setLimit} max={250} />)}
      {hard("gaps with nothing measured", <HonestyLine points={[{ said: 0.1, was: 0.2, count: 3 }, { said: 0.5, was: null, count: 0 }, { said: 0.9, was: 0.7, count: 1 }]} />)}
      {hard("everything within seconds", <EventStrip events={[0, 1, 4].map((second) => ({ id: `${second}`, at: AT + second * 1000, label: "Order", color: "series-1" as const }))} from={AT} to={AT + 5 * 60_000} />)}
      {hard("bands outside the hour, a burst", <EventStrip events={Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, at: AT + 60_000, label: LONG, color: "series-1" }))} from={AT} to={AT + 3_600_000} bands={[{ from: AT - 7_200_000, to: AT - 3_600_000, label: "Stopped" }, { from: AT + 600_000, to: AT + 900_000, label: "Stopped" }, { from: AT + 1_800_000, to: AT + 2_100_000, label: "Stopped" }]} />)}
      {hard("rows of unequal length", <UptimeBars rows={[60, 30, 1].map((count) => ({ id: `${count}`, label: `${count} checks`, state: "Running", tone: "safe", bars: Array.from({ length: count }, (_, i) => ({ at: new Date(AT + (60 - count + i) * 60_000).toISOString(), share: 1 })) }))} />)}
      {hard("one box", <Treemap groups={[{ id: "g", label: LONG, color: "series-2", children: [{ id: "a", label: LONG, value: 1 }] }]} format="usd" height={CHART_HEIGHT.low} />)}
      {hard("no steps took any time", <StepTimeline steps={[{ id: "a", label: LONG, startMs: 0, durationMs: 0, depth: 0, color: "series-1" }]} totalMs={0} />)}
      {hard("one model, long name", <ScoreLadder rows={[{ id: "a", label: LONG, value: 0, low: 0, high: 0 }]} domain={[0, 100]} />)}
      {hard("one part, an empty row", <SplitBar rows={[{ id: "a", label: LONG, parts: [{ label: "All", value: 1, color: "series-1" }] }, { id: "b", label: "Nothing", parts: [] }]} />)}
      {hard("one range, both empty", <ShapePair bins={[{ label: LONG, a: 0, b: 0 }]} aLabel="Real rows" bLabel="Made-up rows" />)}
      <div className="md:col-span-2">
        {hard("a line that skips a step", <FlowGraph nodes={[0, 1, 2].map((column) => ({ id: `${column}`, label: column === 1 ? LONG : "Step", column, row: 0, state: "done" }))} edges={[{ source: "0", target: "2" }]} />)}
      </div>
    </>
  );
}
