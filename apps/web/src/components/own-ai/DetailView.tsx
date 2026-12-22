"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Question } from "@/components/workflows/Question";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useOwnAi, type Loaded, type OwnActions } from "@/hooks/useOwnAi";
import type { Me, TrainChoices } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";
import { dailyLimits, estimatedAndSpent, isUsedUp, money } from "@/lib/own-ai/cost";
import { shownModel, stateOf } from "@/lib/own-ai/state";
import { chosenLines } from "@/lib/own-ai/steps";
import { SUGGESTED, WAYS } from "@/lib/own-ai/words";
import { refusal } from "@/lib/roles";
import { questionOf } from "@/lib/workflows/facts";
import { isOpen } from "@/lib/workflows/run";
import { useHealth } from "@/state/health";
import { CostStep } from "./CostStep";
import { DailyLimits } from "./DailyLimits";
import { ExamplesStep } from "./ExamplesStep";
import { ExamStep } from "./ExamStep";
import { GoalStep } from "./GoalStep";
import { ModelStep } from "./ModelStep";
import { OpenStep } from "./OpenStep";
import { RefereeStep } from "./RefereeStep";
import { SpendingStrip } from "./SpendingStrip";
import { Stale } from "./Stale";
import { Step } from "./Step";
import { TrainStep } from "./TrainStep";

interface Props {
  id: string;
  slug: string;
  words: IndustryWords;
  me: Me | null;
  isStopped: boolean;
}

/** What it was last trained with is the best guess of what is wanted again. */
function firstChoices(own: Loaded["own"]): TrainChoices {
  const trained = own.models.findLast((model) => model.way === "trained");
  return { ways: [own.kind === "sort" ? "simple" : "instructions"], base: trained?.base ?? SUGGESTED[0], rounds: 3, written_examples: 0, gpu: null };
}

export function DetailView({ id, ...rest }: Props) {
  const actions = useOwnAi(id);
  return (
    <PageColumn>
      {actions.data ? <Stale error={actions.error} /> : null}
      <Path actions={actions} {...rest} />
    </PageColumn>
  );
}

/** Loading and loaded share their outer elements, so the back link stays the same one and keeps focus. */
function Path({ actions, slug, words, me, isStopped }: Omit<Props, "id"> & { actions: OwnActions }) {
  const router = useRouter();
  const { health } = useHealth();
  const hasKey = health?.nebius_token_factory.connected ?? null;
  const [picked, setChoices] = useState<TrainChoices | null>(null);
  const [page, focusSoon] = useFocusSoon<HTMLDivElement>();
  const back = (
    <Link className="hit self-start text-base text-accent-text underline" href={withBusiness("/app/own-ai", slug)}>
      All AIs of your own
    </Link>
  );
  if (!actions.data) {
    return (
      <div ref={page} className="contents">
        <div className="flex flex-col items-start gap-3">
          <div className="flex w-full flex-col gap-1">
            {back}
            {actions.error ? <LoadError error={actions.error} onRetry={actions.reload} /> : <Skeleton className="h-toast" />}
          </div>
        </div>
        {actions.error ? null : (
          <>
            <Skeleton className="h-band" />
            <Skeleton className="h-band" />
          </>
        )}
      </div>
    );
  }
  const { own, run } = actions.data;
  // Taken once, when it first arrives: a later model does not change what a person is looking at.
  const choices = picked ?? firstChoices(own);
  if (!picked) setChoices(choices);
  const { spending } = actions.paid;
  const state = stateOf(own, run, hasKey);
  const model = shownModel(own, run);
  const isRunOn = run ? isOpen(run) : false;
  const running = run && isRunOn ? chosenLines(run) : null;
  const canChange = !own.is_ready_made;
  const copy = () => void actions.copy.run().then((made) => made && router.push(withBusiness(`/app/own-ai?ai=${made.id}`, slug)));
  const whyKeep = refusal(me, "add_data");
  const question = run ? questionOf(run, words) : null;
  const asked = question ? run?.steps.find((step) => step.status === "needs_you")?.name : undefined;
  const give = (go: boolean) => run && void actions.answer.run(run.id, go, go ? question?.limit : undefined).then((done) => done && focusSoon("#the-training"));

  return (
    <div ref={page} className="contents">
      <div className="flex flex-col items-start gap-3">
        <div className="flex w-full flex-col gap-1">
          {back}
          <PageHeader title={own.name} question={own.goal} actions={<ExplainSwitch />} />
        </div>
        {question ? (
          <div className="w-full">
            <Question
              job="Train your own AI"
              question={question}
              isPrimary={state.main === "answer"}
              pending={actions.answer.pending}
              why={refusal(me, "train_models")}
              yesWhy={isStopped ? "Start again first: nothing changes while everything is stopped." : null}
              error={actions.answer.error?.detail ?? null}
              onAnswer={give}
            />
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-2 text-base" role="status">
            <Chip tone={state.tone} className={state.tone === "muted" ? "bg-subtle text-secondary" : undefined}>
              {state.label}
            </Chip>
            <span>
              {state.sentence} {state.next}
            </span>
          </p>
        )}
        {state.main === "copy" ? (
          <>
            <Button variant="primary" pending={actions.copy.pending} disabled={whyKeep !== null} onClick={copy}>
              Make a copy to change
            </Button>
            {whyKeep ? <p className="text-dense text-secondary">{whyKeep}</p> : null}
            {actions.copy.error ? <p role="alert" className="text-dense text-critical">{actions.copy.error.detail}</p> : null}
          </>
        ) : null}
      </div>
      <SpendingStrip me={me} paid={actions.paid} />
      {spending && dailyLimits(spending).some(isUsedUp) ? <DailyLimits spending={spending} /> : null}
      <GoalStep own={own} canRemove={canChange} why={refusal(me, "train_models")} remove={actions.remove} onRemoved={() => router.replace(withBusiness("/app/own-ai", slug))} />
      <ExamplesStep own={own} actions={actions} words={words} isPrimary={state.main === "add"} isLocked={isRunOn} canChange={canChange} why={whyKeep} />
      {canChange ? (
        <>
          {/* Keyed by the run: a new one folds both questions, and the end of one leaves what a person is doing there. */}
          <ModelStep key={`model ${run?.id}`} running={running?.model ?? null} own={own} choices={choices} onChange={setChoices} hasKey={hasKey} me={me} isDone={own.models.length > 0 || isRunOn} />
          <CostStep
            key={`cost ${run?.id}`}
            running={running?.cost ?? null}
            isRunOn={isRunOn}
            own={own}
            spent={own.models.findLast((one) => one.way === "trained" && one.spent_usd !== null) ?? null}
            choices={choices}
            onChange={setChoices}
            actions={actions}
            hasKey={hasKey}
            hasRun={spending?.has_run_on_nebius ?? null}
            isPrimary={state.main === "train"}
            isDone={(own.models.length > 0 && state.main !== "train") || isRunOn}
            why={refusal(me, "train_models")}
            onStarted={() => focusSoon("#the-training")}
          />
        </>
      ) : (
        <Step
          title="Which model, and what did it cost?"
          answer={model ? `${WAYS[model.way].name}${model.base ? `, from ${model.base}` : ""}. ${estimatedAndSpent(model) ?? (model.spent_usd ? `It cost ${money(model.spent_usd)}` : "No rented machine was paid for")}.` : "It has no model yet."}
          isDone
        />
      )}
      {run ? <TrainStep run={run} actions={actions} words={words} me={me} onAnswered={() => focusSoon("#the-training")} /> : null}
      <ExamStep own={own} run={run} />
      <RefereeStep own={own} run={run} />
      <OpenStep own={own} run={run} actions={actions} me={me} isPrimary={state.main} canChange={canChange} isAsked={asked === "open_to_users"} />
    </div>
  );
}
