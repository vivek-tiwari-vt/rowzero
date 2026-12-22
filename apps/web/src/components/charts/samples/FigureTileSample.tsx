"use client";

import type { FigureTileData } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { FigureTile } from "../FigureTile";
import { sampleWords } from "./words";

const TILES: { finding: string; shows: string; data: FigureTileData }[] = [
  {
    finding: "Expected savings are up $2,020 on last week",
    shows: "Expected savings in US dollars on each of the last seven days.",
    data: { label: "Expected savings", value: 4120, format: "usd", change: { value: 2020, format: "usd", good: "up", against: "against last week" }, trend: [2100, 2480, 2300, 2950, 3480, 3300, 4120], note: "Over 60 orders" },
  },
  {
    finding: "Three more orders are waiting than yesterday",
    shows: "Number of orders waiting for your OK on each of the last seven days.",
    data: { label: "Waiting for your OK", color: "series-2", value: 7, format: "count", change: { value: 3, format: "count", good: "down", against: "since yesterday" }, trend: [2, 3, 1, 4, 5, 4, 7] },
  },
  {
    finding: "Nothing was measured yet",
    shows: "Time taken to answer one order, in milliseconds.",
    data: { label: "Response time", value: null, format: "ms", note: "Fills after the first order" },
  },
];

export function FigureTileSample() {
  return TILES.map(({ finding, shows, data }) => (
    <ChartCard
      key={data.label}
      words={sampleWords(finding, shows, "The big figure is today. The line runs from a week ago on the left to today.", ["Day", data.label], (data.trend ?? []).map((value, index) => [`Day ${index + 1}`, formatAs(data.format, value)]))}
    >
      {(size) => <FigureTile data={data} height={size === "full" ? FULL_HEIGHT - 120 : undefined} />}
    </ChartCard>
  ));
}
