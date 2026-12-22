"use client";

import { Card } from "@/components/ui/Card";
import { LoadError } from "@/components/ui/LoadError";
import { Skeleton } from "@/components/ui/Skeleton";
import { useWrong } from "@/hooks/useRecord";
import type { Observability } from "@/lib/api/types";
import { dayTime } from "@/lib/when";
import { said } from "@/lib/record/said";
import { failedSteps } from "@/lib/record/shape";

/** The newest failures on the record, and the steps that failed in the chosen stretch. */
export function Wrong({ figures, workspace, signal }: { figures: Observability | null; workspace: string | null; signal: string }) {
  const wrong = useWrong(workspace, signal);
  const lines = (wrong.data?.items ?? []).flatMap(said).slice(0, 5);
  const steps = failedSteps(figures?.steps ?? []);
  return (
    <Card>
      <h3 className="text-title font-semibold">What went wrong lately</h3>
      {wrong.error && !wrong.data ? <LoadError error={wrong.error} onRetry={wrong.reload} /> : null}
      {!wrong.data && !wrong.error ? <Skeleton className="h-band" /> : null}
      {wrong.data && lines.length === 0 ? <p className="text-pretty text-dense text-secondary">
          {workspace ? "No failure is on the record for this business. Parts and sign-ins that failed are listed under Every business." : "No failed sending, part or sign-in is on the record."}
        </p> : null}
      <ul className="flex flex-col">
        {lines.map((line) => (
          <li key={line.id} className="flex flex-col border-b py-2 text-dense last:border-b-0">
            <span className="break-words">{line.text}</span>
            <span className="text-micro text-muted">{dayTime(line.at)}</span>
          </li>
        ))}
      </ul>
      {steps.length ? (
        <p className="text-pretty text-dense text-secondary">
          Steps with errors in the chosen stretch: {steps.map((step) => `${step.label} (${step.errors} of ${step.runs})`).join(", ")}.
        </p>
      ) : null}
    </Card>
  );
}
