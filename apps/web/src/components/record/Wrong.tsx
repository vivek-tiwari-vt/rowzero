"use client";

import { useMemo } from "react";
import { useNotices } from "@/components/shell/useNotices";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { LoadError } from "@/components/ui/LoadError";
import { Skeleton } from "@/components/ui/Skeleton";
import { useNamedRuns, useWrong, type RunRef } from "@/hooks/useRecord";
import { isKnownKind } from "@/lib/activity";
import type { Observability } from "@/lib/api/types";
import { formatAs } from "@/lib/format";
import { failedSteps, inKind, slowRuns } from "@/lib/record/shape";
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
  const failed = useNamedRuns(useMemo(() => figures?.slowest.filter((run) => run.errors > 0), [figures]));
  const runs = failed && figures ? slowRuns(failed.runs.map((run) => inKind(run, workspaces)), figures.hours, failed.names) : [];
  return (
    <Card>
      <h3 id="went-wrong" className="text-title font-semibold">
        What went wrong lately
      </h3>
      {/* First, what the tile above counts: its link lands here. */}
      {figures?.errors ? (
        <p className="text-pretty text-dense text-primary">
          {figures.errors === 1 ? "1 run" : `${formatAs("count", figures.errors)} runs`} had an error in the chosen stretch.
          {steps.length ? ` Steps that failed: ${steps.map((step) => `${step.label} (${step.errors} of ${step.runs})`).join(", ")}.` : ""}
        </p>
      ) : null}
      {runs.length ? (
        <ul className="-ml-3 flex flex-col items-start">
          {runs.map((run) => (
            <li key={run.id}>
              <Button className="h-auto min-h-control whitespace-normal py-1 text-left text-dense" onClick={() => onPick({ traceId: run.id })}>
                {run.label}, {run.figure}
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
