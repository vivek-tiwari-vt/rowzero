"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { Squares } from "@/components/charts/Squares";
import { Waterfall } from "@/components/charts/Waterfall";
import { Correction } from "@/components/data/Correction";
import { Messages } from "@/components/data/Messages";
import { standoutsOf } from "@/components/data/Standouts";
import { StatusWord } from "@/components/data/StatusWord";
import { Fold } from "@/components/report/Fold";
import { Report } from "@/components/report/Report";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { CheckDraw } from "@/components/ui/CheckDraw";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { ApiError } from "@/lib/api/errors";
import type { Decision } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { usd, usdDelta } from "@/lib/format";
import { certainty, fixOf, reading } from "@/lib/labels";
import { inSentence, whatSeemsWrong, worthSteps } from "@/lib/orders/change";
import { looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";
import { waits } from "@/lib/orders/queue";
import { approveLabel, costLine, decidedText } from "@/lib/orders/waiting";

interface Props {
  order: Decision;
  context: OrderContext;
  /** Why this role may not decide, or null. */
  refused: string | null;
  stopped: boolean;
  pending: boolean;
  error: ApiError | null;
  declining: boolean;
  onDeclining: (on: boolean) => void;
  /** Approved here a moment ago: the check draws, then `onNext`, as does "Move on" for one answered elsewhere. */
  approved: boolean;
  onNext: () => void;
  onApprove: () => void;
  onDecline: (label: string) => void;
}

/** What may be wrong, what it suggests, how sure, where the gain comes from, and exactly what will happen. */
export function Waiting({ order, context, refused, stopped, pending, error, declining, onDeclining, approved, onNext, onApprove, onDecline }: Props) {
  const { words } = context;
  const looks = looksOf(words, order, context.safe);
  const fix = order.recommended_action;
  const standing = context.usual.length ? standoutsOf(order.masked_payload, context).map((found) => reading(words, found.column, found.value)) : null;
  const doing = fix ? Object.entries(fix.changes).map(([column, value], index) => (index ? inSentence : String)(fixOf(words, column, value).doing)) : [];
  const costs = fix ? costLine(fix) : null;
  const why = decidedText(order.decided_by, order.execution_status);
  const form = useFocusOnOpen<HTMLDivElement>(declining);
  const [buttons, focusSoon] = useFocusSoon<HTMLDivElement>();
  const count = Math.round(looks.share * 100);
  const steps = fix ? worthSteps(fix) : [];

  return (
    <Section title={orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))} line={orderWhen(words, order)}>
      <div className="flex flex-col gap-1">
        {whatSeemsWrong(looks.problem, certainty(looks.share), standing).map((sentence) => (
          <p key={sentence} className="text-base text-primary">
            {sentence}
          </p>
        ))}
      </div>
      {fix ? (
        <div className="flex flex-col gap-1">
          <p className="text-base font-medium">{doing.join(" and ")}</p>
          <p className="text-dense text-secondary">
            Expected to be worth {usdDelta(fix.delta_ev_usd)}.{why ? ` ${why}.` : ""}
          </p>
          {costs ? <p className="text-dense text-secondary">{costs}</p> : null}
        </div>
      ) : null}
      <div ref={buttons}>
        {approved ? (
          <p className="flex min-h-control items-center gap-2 text-base font-medium" onAnimationEnd={onNext}>
            <CheckDraw />
            Approved
          </p>
        ) : !waits(order) ? (
          <p className="flex min-h-control flex-wrap items-center gap-2 text-dense text-secondary">
            <StatusWord words={words} status={order.execution_status} />
            This has been answered.
            <Button variant="quiet" onClick={onNext}>
              Move on
            </Button>
          </p>
        ) : declining ? (
          <div ref={form}>
            <Correction
              context={context}
              decline
              pending={pending}
              onSubmit={onDecline}
              onCancel={() => {
                focusSoon('[aria-keyshortcuts="d"]');
                onDeclining(false);
              }}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" pending={pending} disabled={refused !== null || stopped || !fix} aria-keyshortcuts="a" onClick={onApprove}>
              {approveLabel(fix?.direct_cost_usd ?? 0)}
            </Button>
            <Button variant="quiet" disabled={refused !== null} aria-keyshortcuts="d" onClick={() => onDeclining(true)}>
              This is wrong
            </Button>
          </div>
        )}
      </div>
      {waits(order) && (refused || stopped) ? <p className="text-dense text-secondary">{refused ?? "Everything is stopped, so nothing can be approved. You can still decline."}</p> : null}
      {error ? <ErrorNote error={error} /> : null}
      <CardRow>
        <ChartCard
          words={{
            finding: `It ${certainty(looks.share) === "may be" ? "may be" : "is " + certainty(looks.share)} this problem: ${count} in 100`,
            shows: "How sure it is.",
            howToRead: "Out of 100 squares, the filled ones are the chance it gives this answer.",
            source: `This ${words.noun.one}, as the model scored it.`,
            table: { head: ["Answer", "In 100"], rows: [[looks.problem, count], ["Something else", 100 - count]] },
          }}
        >
          {() => <Squares data={{ filled: count, color: context.colorOf(looks.key), filledLabel: looks.problem, emptyLabel: "say something else" }} />}
        </ChartCard>
        <ChartCard
          empty={fix ? null : "No fix was priced, so there is no gain to break down."}
          words={{
            finding: fix ? `A yes is expected to be worth ${usd(fix.delta_ev_usd)}` : "No fix is worth it",
            shows: "Where the gain comes from.",
            howToRead: "Start with the money the fix is expected to keep safe, take away what it costs and the trouble it causes, and the rest is its worth.",
            source: `The priced fix for this ${words.noun.one}. Expected, not money received.`,
            table: { head: ["Step", "$"], rows: steps.map((step) => [step.label, Math.round(step.value * 100) / 100]) },
          }}
        >
          {() => <Waterfall steps={steps} format="usd" height={CHART_HEIGHT.low} />}
        </ChartCard>
      </CardRow>
      <div className="border-y">
        <Fold label="What happened here?" isHeading>
          <Report order={order} words={words} />
        </Fold>
      </div>
      {fix ? <Messages decisionId={order.id} /> : null}
    </Section>
  );
}
