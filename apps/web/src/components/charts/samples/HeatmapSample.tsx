"use client";

import type { HeatRow } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import type { Ramp } from "@/lib/palette";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Heatmap } from "../Heatmap";
import { wave } from "./series";
import { sampleWords } from "./words";

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour));
const WEEK: HeatRow[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, d) => ({
  id: day,
  label: day,
  cells: wave(24, 90 + d * 12, 80, d * 2 - 12).map((value, hour) => ({ value: d === 2 && hour < 3 ? null : value })),
}));

const PLACES = ["Home", "Work", "Abroad", "New device"];
const PROBLEMS: HeatRow[] = ["Stolen card", "Borrowed account", "Fake accounts farming a discount"].map((label, row) => ({
  id: label,
  label,
  cells: PLACES.map((_, column) => ({ value: [[120, 340, 2210, 1690], [90, 60, 880, 1450], [0, 40, 30, 160]][row][column] })),
}));

const card = (finding: string, shows: string, name: string, columns: string[], rows: HeatRow[], ramp: Ramp, format: "count" | "usd") => (
  <ChartCard words={sampleWords(finding, shows, "A stronger square is a bigger figure. A dashed square was not measured.", [name, ...columns], rows.map((row) => [row.label, ...row.cells.map((cell) => formatAs(format, cell.value))]))}>
    {(size) => <Heatmap columns={columns} rows={rows} ramp={ramp} format={format} height={size === "full" ? FULL_HEIGHT - 40 : undefined} />}
  </ChartCard>
);

export function HeatmapSample() {
  return (
    <>
      {card("Orders peak late on Sunday evening", "Orders received in each hour of the day (0 to 23), for each weekday.", "Weekday", HOURS, WEEK, "cool", "count")}
      {card("Stolen cards from abroad put the most money at stake", "Money at stake in US dollars for each problem, by where the order came from.", "Problem", PLACES, PROBLEMS, "heat", "usd")}
    </>
  );
}
