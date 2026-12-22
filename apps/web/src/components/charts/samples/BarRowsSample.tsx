"use client";

import type { Datum } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { BarRows } from "../BarRows";
import { ChartCard, FULL_HEIGHT } from "../ChartCard";
import { sampleWords } from "./words";

const FIXES: Datum[] = [
  { id: "face", label: "Fingerprint or face check", value: 147.33 },
  { id: "face-wait", label: "Face check, and wait 15 minutes", value: 140.13 },
  { id: "code", label: "Text the buyer a code", value: 57.45 },
  { id: "call", label: "Ring the buyer", value: null },
  { id: "wait", label: "Only wait 15 minutes", value: -11.19, color: "series-none" },
  { id: "hour", label: "Only wait 1 hour", value: -32.81, color: "series-none" },
];

const HARD: Datum[] = [
  { id: "long", label: "A very long name for a kind of trouble that nobody could shorten: orders paid with several gift cards from newly made accounts", value: 12, color: "series-4" },
  { id: "unbroken", label: "Supercalifragilisticexpialidocious_order_reference", value: 3, color: "series-4" },
  { id: "zero", label: "Nothing at all", value: 0, color: "series-4" },
];

const card = (finding: string, shows: string, rows: Datum[], format: "usd" | "count") => (
  <ChartCard
    words={sampleWords(finding, shows, "Longer to the right is more. A bar to the left of the start costs more than it saves.", ["Name", "Amount"], rows.map((row) => [row.label, formatAs(format, row.value)]))}
  >
    {(size) => <BarRows rows={rows} format={format} height={size === "full" ? FULL_HEIGHT : undefined} onPick={format === "usd" ? () => undefined : undefined} />}
  </ChartCard>
);

export function BarRowsSample() {
  return (
    <>
      {card("A face check is worth the most, about $147", "Expected gain in US dollars from each fix, largest first.", FIXES, "usd")}
      {card("Hard case: long names and a zero", "Number of orders under each name, largest first.", HARD, "count")}
      {card("Hard case: all zeros", "Number of orders under each name.", HARD.map((row) => ({ ...row, value: 0 })), "count")}
      <ChartCard words={sampleWords("Hard case: nothing to rank", "The empty state.", "There is nothing to read yet.", ["Name", "Amount"], [])} empty="Bars appear when the first fix has been priced.">
        {() => null}
      </ChartCard>
    </>
  );
}
