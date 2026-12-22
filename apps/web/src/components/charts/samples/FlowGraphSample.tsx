"use client";

import type { GraphEdge, GraphNode } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { FlowGraph } from "../FlowGraph";
import { sampleWords } from "./words";

const node = (id: string, label: string, column: number, row: number, state: GraphNode["state"], note?: string): GraphNode => ({ id, label, column, row, state, note });
const NODES = [
  node("in", "Order comes in", 0, 1, "done"),
  node("guess", "Guess what is wrong", 1, 1, "done", "Stolen card"),
  node("code", "Text a code", 2, 0, "skipped"),
  node("check", "Face check", 2, 1, "running", "Waiting for the buyer"),
  node("mail", "A very long name for a step nobody could shorten", 2, 2, "failed", "The app did not answer"),
  node("you", "Ask you", 3, 1, "needs_you"),
  node("out", "Release or cancel", 4, 1, "waiting"),
];
const edge = (source: string, target: string, isBusy = false): GraphEdge => ({ source, target, isBusy });
const EDGES = [edge("in", "guess"), edge("guess", "code"), edge("guess", "check", true), edge("guess", "mail"), edge("check", "you"), edge("code", "you"), edge("mail", "you"), edge("you", "out")];

export function FlowGraphSample() {
  return (
    // Across both columns of the kit, or it only ever shows its narrow list.
    <div className="md:col-span-2">
    <ChartCard words={sampleWords("One order is waiting on its face check", "The steps one order goes through and where it is now.", "Read left to right. Every box says its state.", ["Step", "State"], NODES.map((n) => [n.label, n.state.replace("_", " ")]))}>
      {() => <FlowGraph nodes={NODES} edges={EDGES} />}
    </ChartCard>
    </div>
  );
}
