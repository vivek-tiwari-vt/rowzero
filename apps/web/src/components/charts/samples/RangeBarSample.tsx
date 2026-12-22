"use client";

import type { RangeData } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { ChartCard } from "../ChartCard";
import { RangeBar } from "../RangeBar";
import { sampleWords } from "./words";

const card = (finding: string, data: RangeData) => (
  <ChartCard
    words={sampleWords(finding, "Loss on one order in US dollars: what the model expected, and what happened.", "The soft bar runs from low to high. The solid mark is the likely value and the ring is what happened.", ["Value", "Amount"], [["Low", formatAs("usd", data.low)], ["Likely", formatAs("usd", data.likely)], ["High", formatAs("usd", data.high)], ["Actual", formatAs("usd", data.actual ?? null)]])}
  >
    {() => <RangeBar data={data} format="usd" />}
  </ChartCard>
);

export function RangeBarSample() {
  return (
    <>
      {card("The loss landed above the likely value, inside the range", { low: 210, likely: 480, high: 1240, actual: 610 })}
      {card("Hard case: a narrow range with the actual far outside", { low: -40, likely: -20, high: -10, actual: 900 })}
    </>
  );
}
