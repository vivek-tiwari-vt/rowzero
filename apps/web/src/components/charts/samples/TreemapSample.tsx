"use client";

import type { TreeGroup } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Treemap } from "../Treemap";
import { sampleWords } from "./words";

const group = (id: string, label: string, color: TreeGroup["color"], values: [string, number][]): TreeGroup => ({
  id,
  label,
  color,
  children: values.map(([name, value]) => ({ id: `${id} ${name}`, label: name, value })),
});
const GROUPS = [
  group("stolen", "Stolen card", "series-1", [["Face check", 4120], ["Text a code", 1900], ["Wait an hour", 640]]),
  group("borrowed", "Borrowed account", "series-2", [["Ring the buyer", 1500], ["Face check", 700]]),
  group("fake", "Fake accounts", "series-3", [["A very long name for a fix nobody could shorten", 520], ["Nothing", 0], ["Tiny", 6]]),
];

export function TreemapSample() {
  return (
    <ChartCard
      words={sampleWords("Stolen cards hold most of the money at stake", "Money at stake in US dollars by problem, then by best fix.", "A larger box is more money. One colour is one problem.", ["Fix", "At stake"], GROUPS.flatMap((g) => g.children.map((child) => [`${g.label}, ${child.label}`, formatAs("usd", child.value)])))}
      legend={GROUPS.map((g) => ({ label: g.label, color: g.color }))}
    >
      {(size) => <Treemap groups={GROUPS} format="usd" height={size === "full" ? FULL_HEIGHT : undefined} />}
    </ChartCard>
  );
}
