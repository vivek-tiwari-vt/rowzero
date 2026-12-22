"use client";

import type { FlowEdge, FlowNode } from "@/lib/charts";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Flow } from "../Flow";
import { sampleWords } from "./words";

const node = (id: string, label: string, stage: number, color: FlowNode["color"]): FlowNode => ({ id, label, stage, color });
const NODES = [
  node("in", "All orders", 0, "series-none"),
  node("fine", "Fine", 1, "series-none"),
  node("stolen", "Stolen card", 1, "series-1"),
  node("fake", "Fake accounts farming a discount", 1, "series-2"),
  node("none", "Nothing", 1, "series-3"),
  node("left", "Left alone", 2, "series-none"),
  node("check", "Face check", 2, "series-4"),
  node("you", "Asked you", 2, "series-5"),
];
const edge = (source: string, target: string, value: number): FlowEdge => ({ source, target, value });
const EDGES = [
  edge("in", "fine", 120),
  edge("in", "stolen", 34),
  edge("in", "fake", 18),
  edge("in", "none", 0),
  edge("fine", "left", 120),
  edge("stolen", "you", 21),
  edge("stolen", "check", 13),
  edge("fake", "check", 9),
  edge("fake", "left", 9),
];
const label = (id: string) => NODES.find((item) => item.id === id)?.label ?? id;

export function FlowSample() {
  return (
    <ChartCard words={sampleWords("Most orders were fine and left alone", "Where 172 orders went: what each looked like, then what was done.", "Read left to right. A thicker ribbon is more orders. Point at a name to follow it.", ["From to", "Orders"], EDGES.map((e) => [`${label(e.source)} to ${label(e.target)}`, e.value]))}>
      {(size) => <Flow nodes={NODES} edges={EDGES} height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
