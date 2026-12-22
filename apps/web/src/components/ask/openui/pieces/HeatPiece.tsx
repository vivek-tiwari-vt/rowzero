"use client";

import { Heatmap } from "@/components/charts/Heatmap";
import { useWords } from "@/components/shell/useWords";
import { CHART_HEIGHT } from "@/lib/charts";
import { gridOf, mayGoWrongOnly, tableOf } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Frame } from "../Frame";

/** What the column names and the low-to-high scale take under the cells. */
const UNDER = 48;

export function HeatPiece({ title, rows: all }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const rows = mayGoWrongOnly(all);
  const grid = gridOf(rows, words);
  return (
    <Frame
      title={title}
      rows={rows}
      mayGoWrong
      kind="cells"
      height={CHART_HEIGHT.low}
      // Lower cells, so the scale fits under them.
      previewHeight={128}
      finding={grid.finding}
      howToRead={`Each line across is a problem, each column what happened. A square is its share of the ${words.noun.many} shown: the darker, the larger.`}
      table={tableOf(rows, words)}
    >
      {(height) => <Heatmap columns={grid.columns} rows={grid.lines} ramp="cool" format="percent" height={height - UNDER} />}
    </Frame>
  );
}
