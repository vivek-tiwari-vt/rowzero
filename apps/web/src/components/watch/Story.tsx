"use client";

import { Pause, Play } from "lucide-react";
import { memo, useState, type KeyboardEvent, type Ref } from "react";
import { StepPath } from "@/components/charts/StepPath";
import { OrderCard } from "@/components/data/OrderCard";
import { OrderChance } from "@/components/data/OrderChance";
import { OrderFixes } from "@/components/data/OrderFixes";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useDecide, useStage, type useNextOrders } from "@/hooks/useWatch";
import type { Decision, PolicyUpdate } from "@/lib/api/types";
import { certainty, problemOf, rowName } from "@/lib/labels";
import { fixName, looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";
import { waits } from "@/lib/orders/queue";
import { decidedText } from "@/lib/orders/waiting";
import { STEPS } from "@/lib/site";
import { arrowMove, STAGE } from "@/lib/watch";
import { Ending } from "./Ending";
import { Known } from "./Known";
import { StepLearns } from "./StepLearns";
import { StepQuestion } from "./StepQuestion";
import { WatchBand } from "./WatchBand";
import { WaysOn } from "./WaysOn";

interface Props {
  order: Decision;
  context: OrderContext;
  batch: ReturnType<typeof useNextOrders>;
  mode: NonNullable<PolicyUpdate["execution_mode"]>;
  isLive: boolean;
  onAnswered: (order: Decision) => void;
  onFollow: (id: string) => void;
  onAnother: () => void;
  /** Where a followed order puts the focus. */
  topRef: Ref<HTMLDivElement>;
}

const FORM_KEYS = "input, select, textarea, [role=slider], [role=listbox], [role=combobox], dialog";

/** One order, one step on screen. It stops at the fourth until the visitor answers. */
export const Story = memo(function Story({ order, context, batch, mode, isLive, onAnswered, onFollow, onAnother, topRef }: Props) {
  const { words } = context;
  const looks = looksOf(words, order, context.safe);
  const fix = order.recommended_action;
  const isWaiting = waits(order);
  const { stage, move, heading, isStill } = useStage(isWaiting);
  const { answer, teach } = useDecide(order.id, (answered) => {
    onAnswered(answered);
    move({ type: "answered" });
  });
  const [isKnownOpen, setKnownOpen] = useState(isStill);
  const { at, reached } = stage;

  const decline = async (label: string) => {
    if ((await answer.run(false)) !== null && label) await teach.run(label);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // The native event carries what a chart below has prevented.
    const way = arrowMove(event.nativeEvent, (event.target as Element).closest(FORM_KEYS) !== null);
    if (way === "back" || (way === "next" && at < reached)) move({ type: way });
  };

  const name = rowName(words, order.external_row_id);
  const headings = [
    `${orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))} arrives`,
    looks.fine ? `This ${words.noun.one} looks fine` : `The problem ${certainty(looks.share) === "may be" ? "may be" : `is ${certainty(looks.share)}`} “${looks.problem}”`,
    "Fixes get priced",
    isWaiting ? (fix ? `${fixName(words, fix)} for ${name}?` : `What should happen to ${name}?`) : order.execution_status === "approved" || order.execution_status === "declined" ? "Answered" : "Nothing to ask you",
    "It learns",
    `The next 20 ${words.noun.many}`,
  ];
  const known = [
    { step: STEPS[0]!.label, said: orderWhen(words, order) },
    { step: STEPS[1]!.label, said: looks.fine ? "Looks fine" : `${looks.problem}, ${Math.round(looks.share * 100)} in 100` },
    { step: STEPS[2]!.label, said: fix ? fixName(words, fix) : "No fix is worth its cost" },
    { step: STEPS[3]!.label, said: isWaiting ? "Waits for your answer" : decidedText(order.decided_by, order.execution_status) || "Nothing to ask" },
    { step: STEPS[4]!.label, said: teach.data ? `An example of “${problemOf(words, teach.data).name}”` : "Nothing taught yet" },
  ].slice(0, reached + 1);
  const isQuestion = at === STAGE.question && isWaiting;

  return (
    <>
      <WatchBand>
        <div onKeyDown={onKeyDown}>
          <StepPath steps={STEPS} onRail slim current={at < STEPS.length ? at : null} reached={reached} moving={at === STAGE.ending && batch.isRunning && isLive ? "all" : null} onPick={(step) => move({ type: "open", step })} />
        </div>
      </WatchBand>
      <div ref={topRef} tabIndex={-1} onKeyDown={onKeyDown} className="-mt-12 grid grid-cols-1 content-start gap-x-12 gap-y-3 lg:grid-cols-12">
        <section aria-labelledby="watch-step" className="flex min-w-0 flex-col gap-3 lg:col-span-8">
          {/* The controls stand still while the steps under them change height. */}
          <div className="flex flex-col gap-3 lg:flex-row-reverse lg:items-center lg:justify-between">
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="quiet" disabled={at === 0} onClick={() => move({ type: "back" })}>
                Back
              </Button>
              {at < STAGE.question && at === reached && !isStill ? (
                <Button data-leaves icon={stage.isPaused ? Play : Pause} onClick={() => move({ type: "pause" })}>
                  {stage.isPaused ? "Play" : "Pause"}
                </Button>
              ) : null}
              {at < STAGE.ending && !isQuestion ? (
                <Button variant="quiet" data-leaves={isWaiting || undefined} onClick={() => move({ type: "next" })}>
                  Next
                </Button>
              ) : null}
            </div>
            <h2 id="watch-step" ref={heading} tabIndex={-1} className={isQuestion ? "text-hero font-medium" : "text-title font-semibold"}>
              {headings[at]}
            </h2>
          </div>
          {/* After a click the focus reads the heading; this speaks only for the steps that come by themselves. */}
          <p aria-live="polite" className="sr-only">
            {stage.isMoved ? "" : headings[at]}
          </p>
          {at === STAGE.arrives ? <OrderCard order={order} context={context} isStill={isStill} /> : null}
          {at === STAGE.checked ? <OrderChance order={order} context={context} isStill={isStill} /> : null}
          {at === STAGE.priced ? <OrderFixes order={order} context={context} /> : null}
          {at === STAGE.question ? <StepQuestion order={order} context={context} answer={answer} onDecline={(label) => void decline(label)} /> : null}
          {at === STAGE.learns ? <StepLearns order={order} context={context} teach={teach} /> : null}
          {at === STAGE.ending ? <Ending batch={batch} context={context} mode={mode} onFollow={onFollow} /> : null}
          {at === STAGE.ending ? (
            <div className="flex flex-wrap items-center gap-2">
              <WaysOn isDone={batch.isAsked && !batch.isRunning} />
              <Button onClick={onAnother}>Watch another one</Button>
            </div>
          ) : null}
        </section>
        <aside aria-label="What we know so far" className="min-w-0 lg:col-span-4">
          <div className="hidden lg:block">
            <h3 className="pb-2 text-base font-semibold">What we know so far</h3>
            <Known lines={known} />
          </div>
          <div className="lg:hidden">
            <Button aria-expanded={isKnownOpen} onClick={() => setKnownOpen(!isKnownOpen)}>
              What we know so far
            </Button>
            <Disclosure open={isKnownOpen}>
              <Known lines={known} />
            </Disclosure>
          </div>
        </aside>
      </div>
    </>
  );
});
