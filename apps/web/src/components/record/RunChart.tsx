"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { StepTimeline } from "@/components/charts/StepTimeline";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useRunOf, type RunRef } from "@/hooks/useRecord";
import { CHART_HEIGHT } from "@/lib/charts";
import { stepTime } from "@/lib/layout/timeline";
import { stepsOf } from "@/lib/orders/waiting";
import { inKind, orderName } from "@/lib/record/shape";
import { useWorkspace } from "@/state/workspace";

/** One run, step by step: an order's check, or any other stored run. */
export function RunChart({ pick }: { pick: RunRef }) {
  const run = useRunOf(pick);
  const { workspaces } = useWorkspace();
  if (run.error)
    return <Card>{run.error.status === 404 ? <EmptyState message="The steps of this one were not kept. They are kept for up to 7 days." /> : <ErrorNote error={run.error} />}</Card>;
  const steps = run.data ? stepsOf(run.data) : [];
  const total = run.data?.duration_ms ?? 0;
  const what = run.data?.name === "check_order" ? `Checking ${orderName(inKind(run.data, workspaces)) ?? "it"}` : "This run";
  return (
    <ChartCard
      // Room for about eight steps, which is what one check has.
      height={CHART_HEIGHT.high}
      waiting={run.data ? null : { kind: "rows", rows: 8 }}
      empty={run.data && steps.length === 0 ? "Its steps were not kept." : null}
      words={{
        finding: run.data ? `${what} took ${stepTime(total, total)}` : "",
        shows: "Each step, when it started and how long it took.",
        howToRead: "Time runs to the right. A longer bar is a slower step. A step set in from the edge is part of the one above it.",
        source: "The measured times of this one run.",
        table: { head: ["Step", "Started at, ms", "Took, ms"], rows: steps.map((step) => [step.label, Math.round(step.startMs), Math.round(step.durationMs * 100) / 100]) },
      }}
    >
      {() => <StepTimeline steps={steps} totalMs={total} />}
    </ChartCard>
  );
}
