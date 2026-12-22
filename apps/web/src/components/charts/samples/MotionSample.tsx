"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CHART_HEIGHT, type Datum, type FigureTileData, type HeatRow, type Series } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { BarRows } from "../BarRows";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { FigureTile } from "../FigureTile";
import { Heatmap } from "../Heatmap";
import { LineTrend } from "../LineTrend";
import { Ring } from "../Ring";
import { StackedAreas } from "../StackedAreas";
import { days, wave } from "./series";
import { sampleWords } from "./words";

const COLUMNS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Holiday"];
const PLACES = ["Home", "Work", "Abroad", "New device", "Shop"];
const heat = (shift: number): HeatRow[] => PLACES.map((label, row) => ({ id: label, label, cells: wave(COLUMNS.length, 60 + row * 20, 50, row * 3 + shift).map((value) => ({ value })) }));

/** Two sets that differ in all a chart can glide over: how many points, a gap, the range and the order of the rows. */
const SETS: { line: (number | null)[]; bars: Datum[]; ring: number[]; heat: HeatRow[]; tile: FigureTileData }[] = [
  {
    line: wave(12, 120, 40),
    bars: [
      { id: "face", label: "Face check", value: 147 },
      { id: "code", label: "Text a code", value: 98 },
      { id: "call", label: "Ring the buyer", value: 57 },
      { id: "wait", label: "Wait an hour", value: 21 },
    ],
    ring: [24, 9, 5],
    heat: heat(0),
    tile: { label: "Expected savings", value: 4120, format: "usd", change: { value: 620, format: "usd", good: "up", against: "against last week" }, trend: [2100, 2480, 2300, 2950, 3480, 3300, 4120] },
  },
  {
    line: wave(18, 420, 160, 5).map((value, index) => (index === 8 ? null : value)),
    bars: [
      { id: "wait", label: "Wait an hour", value: 310 },
      { id: "call", label: "Ring the buyer", value: 240 },
      { id: "face", label: "Face check", value: 130 },
      { id: "code", label: "Text a code", value: 44 },
    ],
    ring: [8, 22, 14],
    heat: heat(9),
    tile: { label: "Expected savings", value: 9380, format: "usd", change: { value: -240, format: "usd", good: "up", against: "against last week" }, trend: [9900, 9100, 8800, 9400, 9000, 9620, 9100, 9800, 9380] },
  },
];

const KINDS = ["Stolen card", "Borrowed account", "Fake accounts"];
const PARTS = ["Branch one", "Branch two", "Branch three", "Branch four", "Branch five"];
const POINTS = 500;

/** The four ways a change can read: welcome, not welcome, none, and neither good nor bad. */
const CHANGES: FigureTileData[] = [
  { label: "Up, welcome", value: 4120, format: "usd", change: { value: 620, format: "usd", good: "up", against: "against last week" } },
  { label: "Up, not welcome", value: 7, format: "count", change: { value: 3, format: "count", good: "down", against: "since yesterday" } },
  { label: "No change", value: 12, format: "count", change: { value: 0, format: "count", good: "up", against: "since yesterday" } },
  { label: "Neither good nor bad", value: 200, format: "count", change: { value: 40, format: "count", good: "none", against: "since yesterday" } },
];

/** Charts that change while you watch: the way to look at gliding and waiting by eye, and what the browser tests press. */
export function MotionSample() {
  const [set, setSet] = useState(0);
  const [isWaiting, setWaiting] = useState(false);
  const [isLong, setLong] = useState(false);
  const data = SETS[set];
  const dayNames = days(data.line.length);
  const parts: Datum[] = KINDS.map((label, index) => ({ id: label, label, value: data.ring[index] }));
  const long: Series[] = PARTS.map((label, index) => ({ id: label, label, color: `series-${(index + 1) as 1 | 2 | 3 | 4 | 5}`, values: wave(POINTS, 30 + index * 5 + set * 20, 14, index * 7 + set * 4) }));
  const longDays = days(POINTS).map((day, index) => `${day}, ${index + 1}`);
  // Until the data is here the finding is not known.
  const card = (finding: string, ...rest: [shows: string, howToRead: string, head: string[], rows: Parameters<typeof sampleWords>[4]]) => sampleWords(isWaiting ? "" : finding, ...rest);

  return (
    <section aria-label="Motion sample" className="flex min-w-0 flex-col gap-4 md:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="quiet" onClick={() => setSet(1 - set)}>Show other numbers</Button>
        <Button variant="quiet" onClick={() => setWaiting(!isWaiting)}>{isWaiting ? "Show the data" : "Show it waiting"}</Button>
        <Button variant="quiet" onClick={() => setLong(!isLong)}>{isLong ? "Hide 500 points" : "Show 500 points"}</Button>
        <p className="text-dense text-muted">These change the charts below, to watch them move.</p>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <ChartCard words={card("Orders on a moving line", "Orders on each day.", "A higher point means more orders that day. A break in the line is a day that was not measured.", ["Day", "Orders"], data.line.map((value, index) => [dayNames[index], formatAs("count", value)]))} waiting={isWaiting ? { kind: "line" } : null}>
          {(size) => <LineTrend labels={dayNames} series={[{ id: "orders", label: "Orders", color: "series-1", values: data.line }]} format="count" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
        </ChartCard>
        <ChartCard
          words={card("Fixes change places", "Expected gain from each fix, largest first.", "A longer bar means a larger gain.", ["Fix", "Gain"], data.bars.map((row) => [row.label, formatAs("usd", row.value)]))}
          waiting={isWaiting ? { kind: "rows", rows: data.bars.length } : null}
          height={data.bars.length * 32}
        >
          {() => <BarRows rows={data.bars} format="usd" />}
        </ChartCard>
        <ChartCard words={card("Three kinds of trouble", "Orders under each kind.", "The whole ring is every order. Each colour is one kind.", ["Kind", "Orders"], parts.map((part) => [part.label, part.value]))} waiting={isWaiting ? { kind: "ring" } : null} height={CHART_HEIGHT.low}>
          {() => <Ring parts={parts} centre={formatAs("count", data.ring.reduce((sum, value) => sum + value, 0))} centreLabel="orders" format="count" />}
        </ChartCard>
        <ChartCard
          words={card("Busy days by place", "Orders from each place on each day.", "Each square is one place on one day. The key under the grid tells which colour is more orders.", ["Place", ...COLUMNS], data.heat.map((row) => [row.label, ...row.cells.map((cell) => cell.value)]))}
          waiting={isWaiting ? { kind: "cells", rows: PLACES.length, columns: COLUMNS.length } : null}
          height={214}
        >
          {() => <Heatmap columns={COLUMNS} rows={data.heat} ramp="cool" format="count" height={160} />}
        </ChartCard>
        <ChartCard words={card("Expected savings move", "Expected savings in US dollars.", "The large figure is the newest total, under it the change since last week. The line shows the days before.", ["Day", "Savings"], (data.tile.trend ?? []).map((value, index) => [`Day ${index + 1}`, formatAs("usd", value)]))} waiting={isWaiting ? { kind: "figure" } : null} height={123}>
          {() => <FigureTile data={data.tile} />}
        </ChartCard>
        <ChartCard
          words={sampleWords(
            "Four kinds of change",
            "A figure and how it changed, four ways.",
            "Up and down say which way a figure went. The colour says whether that is welcome.",
            ["Case", "Change"],
            CHANGES.map((tile) => [tile.label, formatAs(tile.format, tile.change?.value ?? null)]),
          )}
        >
          {() => (
            <div className="flex flex-col gap-3">
              {CHANGES.map((tile) => (
                <FigureTile key={tile.label} data={tile} />
              ))}
            </div>
          )}
        </ChartCard>
        {isLong ? (
          // Not one of the waiting cards: how five names under the plot will wrap is not known before they are there.
          <ChartCard words={sampleWords("Five hundred points in five areas", "Orders at each of five branches.", "Each colour is one branch; the thicker its band, the more orders it had that day.", ["Day", ...PARTS], longDays.map((day, index) => [day, ...long.map((one) => one.values[index])]))}>
            {(size) => <StackedAreas labels={longDays} series={long} format="count" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
          </ChartCard>
        ) : null}
      </div>
    </section>
  );
}
