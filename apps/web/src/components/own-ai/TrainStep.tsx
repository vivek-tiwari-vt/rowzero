"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { LineTrend } from "@/components/charts/LineTrend";
import { SpendBar } from "@/components/charts/SpendBar";
import { StepTimeline } from "@/components/charts/StepTimeline";
import { Button } from "@/components/ui/Button";
import { RunView } from "@/components/workflows/RunView";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { Me, WorkflowRun } from "@/lib/api/types";
import type { StepBar } from "@/lib/charts";
import type { IndustryWords } from "@/lib/labels";
import { stepTime } from "@/lib/layout/timeline";
import { money, spentMoney } from "@/lib/own-ai/cost";
import { lossFinding } from "@/lib/own-ai/findings";
import { refusal } from "@/lib/roles";
import { isOpen, resultOf, stepName } from "@/lib/workflows/run";
import { Step } from "./Step";

interface Props {
  run: WorkflowRun;
  actions: OwnActions;
  words: IndustryWords;
  me: Me | null;
  onAnswered: () => void;
}

export function TrainStep({ run, actions, words, me, onAnswered }: Props) {
  const { answer } = actions;
  const why = refusal(me, "train_models");
  const facts = (name: string) => (run.steps.find((step) => step.name === name)?.facts ?? {}) as Record<string, unknown>;
  const gpu = facts("train_on_gpu") as { loss?: [number, number, number | null][]; spent_usd?: number };
  const approved = facts("agree_cost").approved_usd as number | undefined;
  const loss = gpu.loss ?? [];
  const bars = run.steps.reduce<StepBar[]>((done, step) => {
    if (!step.ms) return done;
    const last = done.at(-1);
    return [...done, { id: step.name, label: stepName(step.name, words.noun), startMs: last ? last.startMs + last.durationMs : 0, durationMs: step.ms, depth: 0, color: "series-1", failed: step.status === "failed" ? (step.error ?? "failed") : undefined }];
  }, []);
  const total = bars.reduce((sum, bar) => sum + bar.durationMs, 0);
  const slowest = bars.reduce<StepBar | null>((best, bar) => (best && best.durationMs >= bar.durationMs ? best : bar), null);
  const waits = run.status === "needs_you";
  const stop = () => void answer.run(run.id, false).then((done) => done && onAnswered());

  return (
    // The focus target stays when the finished step folds.
    <div id="the-training" tabIndex={-1}>
      <Step title="Training" answer={waits ? "Waits for your answer, at the top of this page." : `${resultOf(run)}.`} isDone={!isOpen(run)}>
        <div className="flex flex-col items-start gap-4">
          {run.status === "running" ? (
            <>
              <Button variant="outline-warn" pending={answer.pending} disabled={why !== null} onClick={stop}>
                Stop the training
              </Button>
              {why || answer.error ? <p role={answer.error ? "alert" : undefined} className="text-dense text-secondary">{why ?? answer.error?.detail}</p> : null}
            </>
          ) : null}
          <div className="w-full">
            {/* `asked` with nothing to show: the waiting step is read at the top of the page, not here again. */}
            <RunView key={run.id} run={run} words={words} asked={waits} />
          </div>
          {gpu.spent_usd !== undefined && approved ? (
            <div className="w-full">
              <ChartCard
                height={48}
                words={{
                  finding: `It has used ${spentMoney(gpu.spent_usd)} of the ${money(approved)} you allowed`,
                  shows: "What the rented machine has cost, against the most you agreed to.",
                  howToRead: "The bar fills as money is spent. The dark line is the limit. The machine is stopped just before it.",
                  source: "The rental as this server counts it, from the moment the machine was asked for.",
                  table: { head: ["So far", "Limit"], rows: [[spentMoney(gpu.spent_usd), money(approved)]] },
                }}
              >
                {() => <SpendBar label="Training" used={gpu.spent_usd!} limit={approved} />}
              </ChartCard>
            </div>
          ) : null}
          {loss.length > 1 ? (
            <div className="w-full">
              <ChartCard
                words={{
                  finding: lossFinding(loss),
                  shows: "How wrong the model is while it learns. Lower is better.",
                  howToRead: "One line is measured on what it learns from, the other on examples it only tries itself out on. If that one rises while the first falls, it is learning by heart.",
                  source: "The progress files the training job writes.",
                  table: { head: ["Step", "Learning from", "Trying out"], rows: loss },
                }}
              >
                {() => (
                  <LineTrend
                    format="decimal"
                    labels={loss.map(([step]) => `Step ${step}`)}
                    series={[
                      { id: "learn", label: "Learning from", color: "series-1", values: loss.map((point) => point[1]) },
                      { id: "tune", label: "Trying out", color: "series-2", values: loss.map((point) => point[2]) },
                    ]}
                  />
                )}
              </ChartCard>
            </div>
          ) : null}
          {total >= 1000 && slowest ? (
            <div className="w-full">
              <ChartCard
                words={{
                  finding: `${slowest.label} took longest, ${stepTime(slowest.durationMs, total)} of ${stepTime(total, total)}`,
                  shows: "Each step and how long it worked. Time spent waiting for your answer is left out.",
                  howToRead: "The steps run top to bottom. A longer bar is a slower step.",
                  source: "The times of this run's own steps.",
                  table: { head: ["Step", "Took"], rows: bars.map((bar) => [bar.label, stepTime(bar.durationMs, total)]) },
                }}
              >
                {() => <StepTimeline steps={bars} totalMs={total} hideSlowest />}
              </ChartCard>
            </div>
          ) : null}
        </div>
      </Step>
    </div>
  );
}
