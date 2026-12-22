"use client";

import { AreaTrend } from "@/components/charts/AreaTrend";
import { useWords } from "@/components/shell/useWords";
import { CHART_HEIGHT } from "@/lib/charts";
import { formatOf, measureName, num, tableOf, trendFinding } from "@/lib/findings/screens";
import type { Row } from "@/lib/screens/rows";
import { Frame } from "../Frame";

export function TrendPiece({ title, rows }: { title: string; rows: readonly Row[] }) {
  const words = useWords();
  const measure = rows[0]?.measure;
  const values = rows.map((row) => num(row.value));
  return (
    <Frame
      title={title}
      rows={rows}
      kind="line"
      height={CHART_HEIGHT.low}
      finding={trendFinding(values, measure, words)}
      howToRead={`Left is oldest. Each point is a stretch of ${words.noun.many} that came one after another.`}
      table={tableOf(rows, words)}
    >
      {(height) => (
        <AreaTrend
          labels={rows.map((row) => `${row.first} to ${row.last}`)}
          series={{ id: "value", label: measureName(words, measure), color: "series-1", values }}
          format={formatOf(measure)}
          height={height}
        />
      )}
    </Frame>
  );
}
