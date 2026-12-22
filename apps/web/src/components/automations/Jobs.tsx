"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { RunView } from "@/components/workflows/RunView";
import { useReveal, type useWorkflows } from "@/hooks/useWorkflows";
import type { Me } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { refusal } from "@/lib/roles";
import { dayTime } from "@/lib/when";
import { duration, findRun, isOpen, KIND_WORDS, resultOf, type Kind } from "@/lib/workflows/run";
import { JobCard } from "./JobCard";

// By the column's own width, not the window's: the rule panel makes this column narrow on a wide screen.
const GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(288px,100%),1fr))] gap-4";
const LOADING = ["improve_models", "clear_queue", "health_round"] as const;

export const RUN_PANEL = "opened-run";

interface Props {
  workflows: ReturnType<typeof useWorkflows>;
  words: IndustryWords;
  me: Me | null;
  isDemo: boolean;
  /** A run's id, or the trace id a line of the record carries. */
  opened: string | null;
  /** What the waiting run asks, in one line. */
  asks: string | null;
  /** The question itself, when the opened run is the one that asks. */
  asked: ReactNode;
  onOpen: (ref: string | null) => void;
}

export function Jobs({ workflows: { jobs, runs, error, reload, start, change }, words, me, isDemo, opened, asks, asked, onOpen }: Props) {
  const run = opened && runs ? findRun(runs, opened) : undefined;
  const panel = useReveal<HTMLDivElement>(run ? opened : null);
  // The API lets one run of a business be unfinished at a time.
  const unfinished = runs?.find(isOpen);
  const busy = (kind: Kind) => {
    if (!unfinished) return null;
    if (unfinished.kind !== kind) return "Another job is not finished: let it finish, or answer it first.";
    return unfinished.status === "running" ? "It is running now." : "Answer it first.";
  };
  const whyChange = refusal(me, "change_rules");
  const failed = start.error ?? change.error;

  return (
    <Section title="Whole jobs it does from start to finish" line="Each runs step by step where you can watch, and asks before the step that acts unless you let it finish alone.">
      {failed ? <p role="alert" className="text-dense text-critical">{failed.detail}</p> : null}
      {opened && runs && !run ? <p className="text-dense text-secondary">That run is not in the list any more, or belongs to another business.</p> : null}
      {run ? (
        <div id={RUN_PANEL} ref={panel} tabIndex={-1} aria-label="The opened run" className="flex min-w-0 flex-col gap-3 border-y py-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-title font-semibold">{KIND_WORDS[run.kind].name}</h3>
            <Button onClick={() => onOpen(null)}>Close</Button>
          </div>
          <RunView key={run.id} run={run} words={words} asked={asked} />
        </div>
      ) : null}
      {error && !jobs ? (
        <LoadError error={error} onRetry={reload} />
      ) : !jobs ? (
        <div className={GRID}>
          {LOADING.map((kind) => (
            <Card key={kind}>
              <div className="flex flex-col gap-1">
                <h3 className="text-title font-semibold">{KIND_WORDS[kind].name}</h3>
                <p className="text-pretty text-dense text-secondary">{KIND_WORDS[kind].does}</p>
              </div>
              <Skeleton className="h-control" />
              <Skeleton className="h-control" />
              <Skeleton className="mt-auto h-18" />
              <Skeleton className="h-control" />
            </Card>
          ))}
        </div>
      ) : (
        <div className={GRID}>
          {jobs.map((job) => (
            <JobCard
              key={job.kind}
              // The newest run, which the published steps may be ahead of the list on.
              job={{ ...job, last_run: runs?.find((one) => one.kind === job.kind) ?? job.last_run }}
              words={words}
              onChange={(body) => void change.run(job.kind, body)}
              onRun={() => void start.run(job.kind).then((made) => made && onOpen(made.id))}
              onOpen={onOpen}
              asks={asks}
              whyChange={whyChange}
              whyRun={refusal(me, KIND_WORDS[job.kind].permission) ?? busy(job.kind)}
              isDemo={isDemo}
              pending={start.pending}
            />
          ))}
        </div>
      )}
      {runs && runs.length > 0 ? (
        <div className="flex flex-col">
          <h3 className="text-base font-semibold">Runs, newest first</h3>
          <ul data-scrolls className="flex max-h-search flex-col overflow-y-auto">
            {runs.map((one) => (
              <li key={one.id} className="border-t first:border-t-0">
                <button type="button" onClick={() => onOpen(one.id)} aria-current={one === run || undefined} className="press flex min-h-row w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-sm px-1 py-2 text-left text-dense hover:bg-subtle">
                  <span className="num text-muted">{dayTime(one.started_at)}</span>
                  <span className="font-medium">{KIND_WORDS[one.kind].name}</span>
                  <span className="min-w-0 flex-1 text-secondary max-md:order-last max-md:basis-full">{resultOf(one)}</span>
                  <span className="num text-muted">{duration(one) ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}
