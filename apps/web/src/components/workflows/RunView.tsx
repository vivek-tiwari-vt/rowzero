"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { FlowGraph } from "@/components/charts/FlowGraph";
import type { WorkflowRun } from "@/lib/api/types";
import { dayTime } from "@/lib/when";
import type { IndustryWords } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";
import { readStep } from "@/lib/workflows/facts";
import { duration, graphOf, resultOf, starter, stepAt, stepName } from "@/lib/workflows/run";
import { StepFigure } from "./StepFigure";

/** A run of any of the four kinds: its steps as a path, and the chosen one in words. Key it by the run's id. */
export function RunView({ run, words, asked }: { run: WorkflowRun; words: IndustryWords; asked?: ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const step = stepAt(run, picked);
  const reading = step ? readStep(step, words) : null;
  const took = duration(run);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-dense text-secondary" role="status">
        {dayTime(run.started_at)}. {starter(run, words.noun)}. {resultOf(run)}
        {took ? `, in ${took}` : ""}.
      </p>
      <FlowGraph {...graphOf(run, words.noun)} wrap={5} chosen={step?.name} onPick={setPicked} />
      {/* The question says all its step does, and stays while another step is looked at. */}
      {asked}
      {step && reading && !(asked && step.status === "needs_you") ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-title font-semibold">{stepName(step.name, words.noun)}</h3>
          <ul className="flex max-w-prose flex-col gap-1 text-base text-secondary">
            {reading.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {reading.links?.length ? (
            <ul className="flex flex-col items-start gap-1">
              {reading.links.map((link) => (
                <li key={link.id}>
                  <Link className="text-base text-accent-text underline" href={withBusiness(`/app/orders?order=${link.id}`, run.workspace_slug)}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {reading.chart ? <StepFigure chart={reading.chart} /> : null}
        </div>
      ) : null}
    </div>
  );
}
