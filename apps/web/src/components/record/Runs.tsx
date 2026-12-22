"use client";

import { memo } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Card } from "@/components/ui/Card";
import { CardRow } from "@/components/ui/CardRow";
import { EmptyState } from "@/components/ui/EmptyState";
import { Section } from "@/components/ui/Section";
import type { RunRef } from "@/hooks/useRecord";
import type { Observability } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { runsFinding } from "@/lib/findings/record";
import { slowRuns } from "@/lib/record/shape";
import { RunChart } from "./RunChart";

interface Props {
  figures: Observability | null;
  /** An order's id, or with `isRun` the id of the run itself: a run of many orders names no one order. */
  sample: string | undefined;
  isRun: boolean;
  /** Whose order the sample is, and what to say when there is none. */
  line: string;
  none: string;
  onPick: (pick: RunRef) => void;
}

/** One order step by step, beside the longest runs; choosing one of those opens its steps. */
export const Runs = memo(function Runs({ figures, sample, isRun, line, none, onPick }: Props) {
  const runs = slowRuns(figures?.slowest ?? [], figures?.hours ?? 24);
  return (
    <Section title="One run, step by step" line={line}>
      <CardRow>
        {sample ? <RunChart key={sample} pick={isRun ? { traceId: sample } : { decisionId: sample }} /> : (
          <Card>
            <EmptyState message={none} />
          </Card>
        )}
        <ChartCard
          waiting={figures ? null : { kind: "rows" }}
          empty={figures && runs.length === 0 ? "The longest runs appear here." : null}
          words={{
            finding: figures ? runsFinding(runs) : "",
            shows: "The longest runs. Choose one to see its steps.",
            howToRead: "A longer bar is a longer run. Times are in UTC.",
            source: "Every run of the chosen stretch.",
            table: { head: ["Run", "Took, ms"], rows: runs.map((run) => [run.label, Math.round(run.value)]) },
          }}
        >
          {(size) => <BarRows rows={runs} format="ms" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} onPick={(traceId) => onPick({ traceId })} />}
        </ChartCard>
      </CardRow>
    </Section>
  );
});
