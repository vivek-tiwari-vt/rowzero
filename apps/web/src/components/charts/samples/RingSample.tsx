"use client";

import type { Datum } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { Ring } from "../Ring";
import { sampleWords } from "./words";

const SHARE: Datum[] = [
  { id: "alone", label: "Handled by itself", value: 38 },
  { id: "you", label: "Asked you", value: 9 },
  { id: "left", label: "Left alone", value: 3, color: "series-none" },
];
const WHOLE: Datum[] = [
  { id: "all", label: "Every order looked fine", value: 50, color: "status-safe" },
  { id: "none", label: "Needed a person", value: 0 },
];

const card = (finding: string, parts: Datum[], centre: string) => (
  <ChartCard words={sampleWords(finding, "Number of the last 50 orders, by who dealt with them.", "The whole ring is every order. Each colour is one share.", ["Who", "Orders"], parts.map((part) => [part.label, formatAs("count", part.value)]))}>
    {(size) => <Ring parts={parts} centre={centre} centreLabel="orders" format="count" height={size === "full" ? FULL_HEIGHT - 140 : undefined} />}
  </ChartCard>
);

export function RingSample() {
  return (
    <>
      {card("It handled 38 of 50 orders without you", SHARE, "50")}
      {card("Hard case: one part and a zero", WHOLE, "50")}
    </>
  );
}
