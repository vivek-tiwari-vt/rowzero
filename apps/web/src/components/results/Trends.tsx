"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { MiniTrends } from "@/components/charts/MiniTrends";
import { CHART_HEIGHT } from "@/lib/charts";
import { problemsIn, runsOf, trendsFinding } from "@/lib/findings/results";
import { problemOf } from "@/lib/labels";
import { emptyText, type ResultsData } from "./shared";

/** Each problem over time, one small line each. */
export function Trends({ data }: { data: ResultsData }) {
  const { context, insights, failed, onFilter } = data;
  const shown = data.without("problem");
  const { filter } = data;
  const { words } = context;
  const { noun } = words;
  const runs = runsOf(shown);
  const rows = problemsIn(shown.points).map(({ problem }) => {
    const values = runs.map((run) => run.points.filter((point) => point.status !== "no_action" && point.problem === problem).length);
    return { id: problem, label: problemOf(words, problem).short, color: context.colorOf(problem), values, last: values.at(-1) ?? null };
  });
  const isWaiting = !insights && !failed;

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "rows", rows: 3 } : null}
      empty={emptyText(data, rows.length > 0, "A line appears for each problem that comes up.")}
      words={{
        finding: isWaiting ? "" : trendsFinding(rows.map((row) => ({ name: row.label, values: row.values.slice(runs[0]?.isShort ? 1 : 0) }))),
        shows: `How often each problem came up, from the first ${noun.one} to the latest.`,
        howToRead: `Each row is one problem; each point counts it in one group of ${noun.many}. The figure is the latest group; the oldest may hold fewer. Choose a row to narrow the page to it.`,
        source: `${shown.points.length} stored ${noun.many}, in groups by the number each came in with.`,
        table: { head: [noun.many, ...rows.map((row) => row.label)], rows: runs.map((run, index) => [run.label, ...rows.map((row) => row.values[index]!)]) },
      }}
    >
      {(size) => <MiniTrends labels={runs.map((run) => run.label)} rows={rows} format="count" height={size === "full" ? undefined : CHART_HEIGHT.high} chosen={filter.problem} onPick={(id) => onFilter({ problem: id })} />}
    </ChartCard>
  );
}
