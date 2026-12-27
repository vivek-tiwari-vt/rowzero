"use client";

import { useState } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { SpanRows } from "@/components/charts/SpanRows";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { LoadError } from "@/components/ui/LoadError";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useHubModel } from "@/hooks/useHub";
import { useEstimate, type OwnActions } from "@/hooks/useOwnAi";
import type { OwnAiOut, OwnModelOut, TrainChoices } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { compareGpu, costCaveat, costSentence, estimatedAndSpent, money, trainButton, withWays } from "@/lib/own-ai/cost";
import { costFinding } from "@/lib/own-ai/findings";
import { FEWEST } from "@/lib/own-ai/state";
import { CANNOT_RENT, COST_PARTS, GPUS } from "@/lib/own-ai/words";
import { utcStamp } from "@/lib/format";
import { Step } from "./Step";

interface Props {
  own: OwnAiOut;
  /** The newest model that was paid for, to set its estimate beside what it cost. */
  spent: OwnModelOut | null;
  choices: TrainChoices;
  onChange: (choices: TrainChoices) => void;
  actions: OwnActions;
  hasKey: boolean | null;
  /** Whether a job has ever run at Nebius. */
  hasRun: boolean | null;
  isPrimary: boolean;
  isRunOn: boolean;
  /** What the run that is on has agreed to; null when none is. */
  running: string | null;
  isDone: boolean;
  why: string | null;
  onStarted: () => void;
}

export function CostStep({ own, spent, choices, onChange, actions, hasKey, hasRun, isPrimary, isRunOn, running, isDone, why, onStarted }: Props) {
  const trains = choices.ways.includes("trained");
  const needsModel = trains && !choices.base;
  const { estimate, isStale, error, reload } = useEstimate(own.id, needsModel ? null : choices, `${own.examples}`);
  const { model } = useHubModel(trains ? (choices.base ?? null) : null);
  // The licence that was read is remembered by its model's name, so the tick never carries to another one.
  const [readFor, setReadFor] = useState<string | null>(null);
  const hasRead = choices.base !== null && choices.base !== undefined && readFor === choices.base;
  const [step, focusSoon] = useFocusSoon<HTMLDivElement>();
  const { train } = actions;
  const cannot = estimate?.cannot_rent ? CANNOT_RENT[estimate.cannot_rent] : null;
  const button = trainButton(estimate, choices.ways, cannot);
  const mustRead = trains && model?.licence_use === "read_first";
  const noKey = own.kind === "write" && hasKey === false ? "A writing job is judged by an AI that needs a Token Factory key, which is not connected." : null;
  const blocked =
    why ??
    (own.examples < FEWEST ? `Add at least ${FEWEST} examples with an answer first.` : null) ??
    noKey ??
    (needsModel ? "Choose the model to start from." : null) ??
    (mustRead && !hasRead ? "Read the model's licence and tick the box." : null) ??
    button.why ??
    (isStale ? "Waiting for the cost." : null);
  const switchTo = button.switchTo as TrainChoices["ways"] | undefined;
  const sentence = needsModel ? "Choose a model to see what it costs" : costSentence(estimate, trains);
  const caveat = costCaveat(hasRun, estimate);
  const rows = estimate?.lines.map((line) => ({ id: line.part, label: COST_PARTS[line.part], low: line.low_usd, high: line.high_usd })) ?? [];
  const simpleOnly = own.kind === "sort" && trains && estimate !== null && !estimate.can_rent && !(button.switchTo?.join() === "simple");

  const choose = (next: TrainChoices) => {
    focusSoon();
    onChange(next);
  };
  const cantRent = trains && estimate && !estimate.can_rent ? (cannot ?? "This model fits no graphics card here.") : null;

  const start = async () => {
    if (!estimate || isStale) return;
    // Another amount is answered with 409: the new one is read and shown, and only a person presses again.
    const run = await train.run({ ...choices, approved_limit_usd: estimate.limit_usd, read_licence: hasRead });
    if (run) onStarted();
    else await reload();
  };

  return (
    <Step title="What will it cost?" answer={running ?? `${(spent && estimatedAndSpent(spent)) ?? sentence}.`} openLine="Low and high, for all its parts together." isDone={isDone}>
      <div ref={step} tabIndex={-1} aria-busy={isStale && !needsModel} className={cn("flex flex-col items-start gap-4", isStale && estimate && "opacity-60")}>
        <h3 className="text-figure font-medium">{sentence}</h3>
        {caveat ? <p className="text-dense text-warn">{caveat}</p> : null}
        {error && estimate ? <p role="alert" className="text-dense text-critical">{error.detail}</p> : null}
        {error && !estimate ? <LoadError error={error} onRetry={reload} /> : null}
        {!estimate && !error && !needsModel ? <Skeleton className="h-band" /> : null}
        {estimate && rows.length && estimate.high_usd > 0 ? (
          <div className="w-full">
            <ChartCard
              words={{
                finding: costFinding(rows),
                shows: "What each part of this training could cost, from its low to its high amount.",
                howToRead: "All boxes share one scale that starts at nothing. A wider box means less is known.",
                source: `Price list read on ${utcStamp(`${estimate.prices_read_on}T00:00:00Z`).split(",")[0]}, without tax, for ${estimate.learning_examples} examples to learn from.`,
                table: { head: ["Part", "Low", "High"], rows: rows.map((r) => [r.label, money(r.low), money(r.high)]) },
              }}
            >
              {() => <SpanRows rows={rows} />}
            </ChartCard>
          </div>
        ) : null}
        {estimate?.chosen ? (
          <>
            <p className="max-w-prose text-base">
              On {GPUS[estimate.chosen.gpu]}, {money(estimate.chosen.usd_per_hour)} an hour, for about {Math.round(estimate.chosen.low_minutes)} to {Math.round(estimate.chosen.high_minutes)} min. Kept open to users it costs{" "}
              {money(estimate.open_per_hour_usd)} an hour, {money(estimate.open_per_day_usd)} a day, if nobody turns it off. Worst case, if our server stops: {money(estimate.worst_case_usd)}.
            </p>
            {estimate.others.length ? (
              <ul className="flex w-full flex-col">
                {estimate.others.map((other) => (
                  <li key={other.gpu} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-b-0">
                    <span className="min-w-0 text-dense">
                      <span className="font-medium">{GPUS[other.gpu]}</span>: {money(other.low_usd)} to {money(other.high_usd)}. {compareGpu(other, estimate.chosen!)}.
                    </span>
                    <Button variant="ghost" aria-label={`Use ${GPUS[other.gpu]}`} onClick={() => choose({ ...choices, gpu: other.gpu })}>
                      Use this one
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
        {mustRead ? (
          <Checkbox checked={hasRead} onChange={(isRead) => setReadFor(isRead ? (choices.base ?? null) : null)}>
            I have read the licence of {choices.base} ({model?.licence ?? "not stated"})
          </Checkbox>
        ) : null}
        {cantRent ? <p className="text-base text-warn">{cantRent}</p> : null}
        {/* While a run is on or waits there is nothing to start. */}
        {isRunOn ? null : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant={isPrimary ? "primary" : "quiet"} pending={train.pending} disabled={switchTo ? isStale : blocked !== null} onClick={() => (switchTo ? onChange(withWays(choices, switchTo)) : void start())}>
                {button.label}
              </Button>
              {simpleOnly ? (
                <Button variant="quiet" onClick={() => choose({ ...withWays(choices, ["simple"]), written_examples: 0 })}>
                  Use word counting only, for $0.00
                </Button>
              ) : null}
            </div>
            {blocked && !switchTo && blocked !== cantRent ? <p className="text-dense text-secondary">{blocked}</p> : null}
          </>
        )}
        {train.error ? (
          <p className="text-dense text-critical" role="alert">
            {train.error.detail}
          </p>
        ) : null}
      </div>
    </Step>
  );
}
