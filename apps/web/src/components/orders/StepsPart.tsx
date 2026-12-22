"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { StepTimeline } from "@/components/charts/StepTimeline";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useRun } from "@/hooks/useOrderDetails";
import type { Decision } from "@/lib/api/types";
import { ms } from "@/lib/format";
import { stepsOf } from "@/lib/orders/waiting";

/** The run that checked this order. */
export function StepsPart({ order }: { order: Decision }) {
  const run = useRun(order.id);
  if (run.error) return run.error.status === 404 ? <EmptyState message="Its steps were not kept." /> : <ErrorNote error={run.error} />;
  if (!run.data) return <Skeleton className="h-band" />;
  const steps = stepsOf(run.data);
  const total = run.data.duration_ms;
  return (
    <ChartCard
      empty={steps.length === 0 ? "Its steps were not kept." : null}
      words={{
        finding: `Checking it took ${ms(total)}`,
        shows: "Each step, when it started and how long it took.",
        howToRead: "Time runs to the right. A longer bar is a slower step.",
        source: "The measured run of this check.",
        table: { head: ["Step", "Started at, ms", "Took, ms"], rows: steps.map((step) => [step.label, Math.round(step.startMs), Math.round(step.durationMs * 100) / 100]) },
      }}
    >
      {() => <StepTimeline steps={steps} totalMs={total} />}
    </ChartCard>
  );
}
