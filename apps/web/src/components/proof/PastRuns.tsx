"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { LineTrend } from "@/components/charts/LineTrend";
import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { DataCell, DataRow, DataTable, type DataColumn } from "@/components/ui/DataTable";
import type { ArenaRunRecord } from "@/lib/api/types";
import { LANES, learningCurve, runRows } from "@/lib/arena";
import { CHART_HEIGHT } from "@/lib/charts";
import { formatAs, utcStamp } from "@/lib/format";
import type { Noun } from "@/lib/findings/record";

const outOf100 = (value: number | null | undefined) => (value == null ? "not measured" : formatAs("score", value * 100));

/** Every stored run, and whether more examples helped. */
interface Props {
  runs: readonly ArenaRunRecord[];
  shown: string | null;
  isRunning: boolean;
  isLoading: boolean;
  noun: Noun;
  onShow: (run: ArenaRunRecord) => void;
}

export function PastRuns({ runs, shown, isRunning, isLoading, noun, onShow }: Props) {
  const why = useId();
  const curve = learningCurve(runs);
  const labels = curve.map((row) => `${row.anchors} examples`);
  const series = LANES.map(({ id, name, color }) => ({ id, label: name, color, values: curve.map((row) => (row[id] === undefined ? null : row[id] * 100)) })).filter((entry) =>
    entry.values.some((value) => value !== null),
  );
  const columns: DataColumn[] = [
    { key: "time", label: "When" },
    { key: "examples", label: "Examples", align: "right" },
    { key: "orders", label: noun.many.charAt(0).toUpperCase() + noun.many.slice(1), align: "right" },
    ...LANES.map(({ id, name }) => ({ key: id, label: name, align: "right" as const })),
    { key: "show", label: <span className="sr-only">Show</span> },
  ];

  return (
    <>
      <ChartCard
        waiting={isLoading ? { kind: "line" } : null}
        empty={isLoading || curve.length ? null : "A point appears with each run."}
        words={{
          finding: isLoading ? "" : curve.length > 1 ? "Score out of 100, by how many examples each could learn from" : "Run it with more or fewer examples to compare",
          shows: "The newest run at each number of examples.",
          howToRead: "A line that climbs to the right learned more from more examples.",
          source: `${runs.length} stored runs.`,
          table: { head: ["Examples", ...series.map((entry) => entry.label)], rows: curve.map((row, index) => [row.anchors, ...series.map((entry) => formatAs("score", entry.values[index]!))]) },
        }}
      >
        {(size) => <LineTrend labels={labels} series={series} format="score" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} />}
      </ChartCard>
      {isRunning && runs.length ? (
        <p id={why} className="text-dense text-secondary">
          A stored run can be shown once this one has ended or you press Stop.
        </p>
      ) : null}
      {runs.length ? (
        <DataTable caption="Stored runs, newest first. Score out of 100." columns={columns}>
          {runRows(runs).map((row, index) => (
            <DataRow key={row.id}>
              <DataCell>{utcStamp(row.createdAt)}</DataCell>
              <DataCell align="right">{row.anchors}</DataCell>
              <DataCell align="right">{row.testRows}</DataCell>
              {LANES.map(({ id }) => (
                <DataCell key={id} align="right">
                  {outOf100(row.lanes[id]?.macroF1)}
                </DataCell>
              ))}
              <DataCell align="right">
                {/* aria-disabled, not disabled: a button that was just pressed keeps the keyboard's place. */}
                <Button aria-pressed={row.id === shown} aria-disabled={isRunning || row.id === shown} aria-describedby={isRunning ? why : undefined} className="aria-disabled:cursor-not-allowed aria-disabled:text-muted" onClick={isRunning || row.id === shown ? undefined : () => onShow(runs[index]!)}>
                  {row.id === shown ? "Shown above" : "Show"}
                </Button>
              </DataCell>
            </DataRow>
          ))}
        </DataTable>
      ) : null}
    </>
  );
}
