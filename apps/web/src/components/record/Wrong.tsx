"use client";

import { useNotices } from "@/components/shell/useNotices";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { LoadError } from "@/components/ui/LoadError";
import { Skeleton } from "@/components/ui/Skeleton";
import { useWrong, type RunRef } from "@/hooks/useRecord";
import { isKnownKind } from "@/lib/activity";
import type { Observability } from "@/lib/api/types";
import { formatAs } from "@/lib/format";
import { failedRuns, failedSteps, inKind } from "@/lib/record/shape";
import { useWorkspace } from "@/state/workspace";
import { LogList } from "./LogList";

const NONE: readonly string[] = [];

interface Props {
  figures: Observability | null;
  workspace: string | null;
  signal: string;
  onPick: (pick: RunRef) => void;
}

/** The newest failures on the record, and the runs and steps that failed in the chosen stretch. */
export function Wrong({ figures, workspace, signal, onPick }: Props) {
  const wrong = useWrong(workspace, signal);
  const toNotice = useNotices();
  const { workspaces } = useWorkspace();
  const lines = (wrong.data?.items ?? [])
    .filter((line) => isKnownKind(line.kind))
    .slice(0, 5)
    .map((line) => ({ line, notice: toNotice(line), business: "" }));
  const steps = failedSteps(figures?.steps ?? []);
  const runs = figures ? failedRuns(figures.failed.map((run) => inKind(run, workspaces)), figures.hours) : [];
  return (
    <Card>
      <h3 id="went-wrong" className="text-title font-semibold">
        What went wrong
      </h3>
      {/* First, what the tile above counts: its link lands here. */}
      {figures?.errors ? (
        <p className="text-pretty text-dense text-primary">
          {figures.errors === 1 ? "1 run" : `${formatAs("count", figures.errors)} runs`} had an error in the chosen stretch.
          {steps.length ? ` Steps that failed: ${steps.map((step) => `${step.label} (${step.errors} of ${step.runs})`).join(", ")}.` : ""}
        </p>
      ) : null}
      {runs.length ? (
        <ul aria-label="Runs that failed" className="-ml-3 flex max-h-notify flex-col items-start overflow-auto">
          {runs.map((run) => (
            <li key={run.id}>
              <Button className="h-auto min-h-control whitespace-normal py-1 text-left text-dense" onClick={() => onPick({ traceId: run.id })}>
                <span className="min-w-0 break-words">
                  {run.label}
                  <span className="block text-secondary">{run.said}</span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {wrong.error && !wrong.data ? <LoadError error={wrong.error} onRetry={wrong.reload} /> : null}
      {!wrong.data && !wrong.error ? <Skeleton className="h-band" /> : null}
      {wrong.data && lines.length === 0 ? (
        <p className="text-pretty text-dense text-secondary">
          {workspace ? "No failed sending or job is on the record for this business. Parts and sign-ins that failed are listed under Every business." : "No failed sending, part or sign-in is on the record."}
        </p>
      ) : null}
      <LogList lines={lines} listKey={workspace ?? ""} fresh={NONE} isStale={false} onPick={onPick} />
    </Card>
  );
}
