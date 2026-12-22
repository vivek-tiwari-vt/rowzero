"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { Workflow, WorkflowUpdate } from "@/lib/api/types";
import { formatAs } from "@/lib/format";
import type { IndustryWords } from "@/lib/labels";
import { dayTime } from "@/lib/when";
import { KIND_WORDS, resultOf, starter, typedEvery, WHEN_WORDS, whenOf, whenText, withWhen, type When } from "@/lib/workflows/run";

interface Props {
  job: Workflow;
  words: IndustryWords;
  onChange: (body: WorkflowUpdate) => void;
  onRun: () => void;
  onOpen: (runId: string) => void;
  /** The question, when this job's last run waits for an answer. */
  asks: string | null;
  /** Why this person may not change the settings, or run it. */
  whyChange: string | null;
  whyRun: string | null;
  isDemo: boolean;
  pending: boolean;
}

export function JobCard({ job, words, onChange, onRun, onOpen, asks, whyChange, whyRun, isDemo, pending }: Props) {
  const { name, does } = KIND_WORDS[job.kind];
  // The one job that may spend money alone says how much.
  const said = job.kind === "clear_queue" ? does.replace("a budget", formatAs("usd", job.settings.budget_usd)) : does;
  const { when, every } = whenOf(job);
  const [typed, setTyped] = useState<string | null>(null);
  const unit = whenText(when, every, words.noun).unit;
  const locked = whyChange !== null;
  const run = job.last_run;
  const commit = () => {
    const next = typedEvery(typed, every);
    if (next !== null) onChange(withWhen(job.settings, when, next));
    setTyped(null);
  };
  return (
    <Card>
      <div className="flex flex-col gap-1">
        <h3 className="text-title font-semibold">{name}</h3>
        <p className="text-pretty text-dense text-secondary">{said}</p>
      </div>
      <div className="flex flex-col items-start gap-2">
        <Select
          label={`When "${name}" runs`}
          disabled={locked}
          options={(Object.keys(WHEN_WORDS) as When[]).map((value) => ({ value, label: whenText(value, 0, words.noun).label }))}
          value={when}
          onChange={(next) => onChange(withWhen(job.settings, next, WHEN_WORDS[next].start))}
        />
        {unit ? (
          <label className="flex flex-wrap items-center gap-2 text-dense text-secondary">
            Every
            <span className="w-18">
              <Input
                type="number"
                className="num text-right"
                disabled={locked}
                min={WHEN_WORDS[when].min}
                max={WHEN_WORDS[when].max}
                value={typed ?? every}
                onChange={(event) => setTyped(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => event.key === "Enter" && commit()}
              />
            </span>
            {unit}
          </label>
        ) : null}
        {isDemo && when === "every_hours" ? <p className="text-dense text-muted">A demo business runs it by button only.</p> : null}
        {/* The health check never acts, so it has nothing to finish alone. */}
        {job.kind === "health_round" ? null : (
          <Switch checked={job.settings.finish_alone} disabled={locked} onChange={(finish_alone) => onChange({ is_on: job.is_on, settings: { ...job.settings, finish_alone } })}>
            May finish alone
          </Switch>
        )}
      </div>
      <div className="mt-auto flex flex-col items-start gap-2">
        {run ? (
          <p className="text-dense text-secondary">
            Last run {dayTime(run.started_at)}. {starter(run, words.noun)}. {resultOf(run)}.
          </p>
        ) : (
          <p className="text-dense text-muted">It has not run yet.</p>
        )}
        {run?.status === "needs_you" && asks ? (
          <p className="text-base font-medium text-warn">
            {asks}{" "}
            <a className="text-accent-text underline" href="#question">
              Answer at the top
            </a>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="quiet" pending={pending} disabled={whyRun !== null} onClick={onRun}>
            Run it now
          </Button>
          {run ? <Button onClick={() => onOpen(run.id)}>Open the run</Button> : null}
        </div>
        {whyRun ?? whyChange ? <p className="text-dense text-muted">{whyRun ?? whyChange}</p> : null}
      </div>
    </Card>
  );
}
