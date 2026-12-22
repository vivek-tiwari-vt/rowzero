"use client";

import { Histogram } from "@/components/charts/Histogram";
import { useWords } from "@/components/shell/useWords";
import { CHART_HEIGHT } from "@/lib/charts";
import { spreadOf, spreadTable } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Frame } from "../Frame";

export function SpreadPiece({ title, rows }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const spread = spreadOf(rows);
  return (
    <Frame
      title={title}
      rows={rows}
      kind="bars"
      height={CHART_HEIGHT.low}
      finding={spread.finding}
      howToRead="Each bar is a range of certainty in percent; the taller it is, the larger the share of answers in it."
      table={spreadTable(spread.bins, words)}
    >
      {(height) => <Histogram bins={spread.bins} format="percent" height={height} />}
    </Frame>
  );
}
