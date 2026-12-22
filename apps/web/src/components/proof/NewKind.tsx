"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LineTrend } from "@/components/charts/LineTrend";
import { chartRows, LANES, type ArenaState } from "@/lib/arena";
import { CHART_HEIGHT } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import type { Noun } from "@/lib/findings/record";

/** The score as the orders went by, and from which order on the orders changed. */
export function NewKind({ state, noun }: { state: ArenaState; noun: Noun }) {
  const rows = chartRows(state.points, "macroF1");
  const series = LANES.filter(({ id }) => rows.some((row) => row[id] !== undefined)).map(({ id, name, color }) => ({
    id,
    label: name,
    color,
    values: rows.map((row) => (row[id] === undefined ? null : row[id] * 100)),
  }));
  const { zero_day_start: start, zero_day_rows: changed } = state.summary ?? {};
  const labels = rows.map((row) => String(row.done));
  const finding =
    start != null && changed
      ? `From ${noun.one} ${start + 1} on, the ${noun.many} change: some problems come more often and look different`
      : `The score as the ${noun.many} went by`;

  return (
    <ChartCard
      empty={rows.length ? null : state.status === "running" ? `The lines start with the first ${noun.many} checked.` : "Only a run made now shows this. Stored runs do not keep it."}
      words={{
        finding,
        shows: `Score out of 100 over all ${noun.many} checked so far.`,
        howToRead: "A line that drops after the change lost ground on it. The score counts every kind of problem equally.",
        source: rows.length ? "The run made on this page just now." : "No run made on this page.",
        table: { head: [`${noun.many} checked`, ...series.map((entry) => entry.label)], rows: labels.map((label, index) => [label, ...series.map((entry) => formatAs("score", entry.values[index]!))]) },
      }}
    >
      {(size) => <LineTrend labels={labels} series={series} format="score" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
    </ChartCard>
  );
}
