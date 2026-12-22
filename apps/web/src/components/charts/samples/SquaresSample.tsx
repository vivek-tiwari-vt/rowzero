"use client";

import type { SquaresData } from "@/lib/charts";
import { ChartCard } from "../ChartCard";
import { Squares } from "../Squares";
import { sampleWords } from "./words";

const card = (finding: string, filled: number, filledLabel: string) => {
  const data: SquaresData = { filled, color: "series-1", filledLabel, emptyLabel: "would be something else" };
  return (
    <ChartCard words={sampleWords(finding, "How sure it is about one order, out of 100.", "Each square is one in 100. Filled squares count towards the answer.", ["Answer", "In 100"], [[filledLabel, filled], [data.emptyLabel, 100 - filled]])}>
      {() => <Squares data={data} />}
    </ChartCard>
  );
};

export function SquaresSample() {
  return (
    <>
      {card("Very likely a stolen card", 84, "look like a stolen card")}
      {card("Hard case: none at all, with a long name", 0, "look like orders paid with several gift cards from newly made accounts that nobody could shorten")}
    </>
  );
}
