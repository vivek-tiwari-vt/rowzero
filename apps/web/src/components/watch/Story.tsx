"use client";

import { memo, useRef, useState } from "react";
import { StatusWord } from "@/components/data/StatusWord";
import { Correction } from "@/components/data/Correction";
import { Messages } from "@/components/data/Messages";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Squares } from "@/components/charts/Squares";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Section } from "@/components/ui/Section";
import { useFocusBack } from "@/hooks/useFocusBack";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useDecide } from "@/hooks/useWatch";
import type { Decision } from "@/lib/api/types";
import { usd, usdDelta, utcStamp } from "@/lib/format";
import { certainty, problemOf } from "@/lib/labels";
import { fixName, looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";
import { waits } from "@/lib/orders/queue";
import { approveLabel, costLine, decidedText } from "@/lib/orders/waiting";
import { Sent } from "./Sent";

interface Props {
  order: Decision;
  context: OrderContext;
  onAnswered: (order: Decision) => void;
  onAnother: () => void;
}

/** One order through the five steps. It stops at the fourth until the visitor answers. */
export const Story = memo(function Story({ order, context, onAnswered, onAnother }: Props) {
  const { words } = context;
  const noun = words.noun.one;
  const looks = looksOf(words, order, context.safe);
  const fix = order.recommended_action;
  const count = Math.round(looks.share * 100);
  const isWaiting = waits(order);
  const [isDeclining, setIsDeclining] = useState(false);
  const [isTeaching, setIsTeaching] = useState(false);
  const { answer, teach } = useDecide(order.id, onAnswered);
  const taught = teach.data ? problemOf(words, teach.data).name : null;
  // Only the visitor's own answer moves the focus down; an order that arrives answered is read from the top.
  const end = useFocusOnOpen<HTMLDivElement>(answer.data !== null && !isWaiting);
  const declineForm = useFocusOnOpen<HTMLDivElement>(isDeclining);
  const teachForm = useFocusOnOpen<HTMLDivElement>(isTeaching);
  const declineOpener = useRef<HTMLSpanElement>(null);
  const teachOpener = useRef<HTMLDivElement>(null);
  useFocusBack(declineOpener, isDeclining);
  useFocusBack(teachOpener, isTeaching);
  const fixes = [...order.priced_fixes].sort((a, b) => b.delta_ev_usd - a.delta_ev_usd);
  const why = decidedText(order.decided_by, order.execution_status);
  const costs = fix ? costLine(fix) : null;

  const decline = async (label: string) => {
    if ((await answer.run(false)) !== null && label) await teach.run(label);
  };

  return (
    <div className="flex flex-col gap-12">
      <Section title={`1. ${orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))} arrives`} line={orderWhen(words, order)}>
        <p className="max-w-prose text-base">
          {usd(order.value_at_risk_usd)} is at stake on this {noun}.
        </p>
      </Section>

      <Section title="2. It gets checked" line={looks.fine ? `This ${noun} looks fine.` : `The problem ${certainty(looks.share) === "may be" ? "may be" : `is ${certainty(looks.share)}`} “${looks.problem}”.`}>
        <ChartCard
          words={{
            finding: `${looks.problem}: ${count} in 100`,
            shows: "How sure it is.",
            howToRead: "Out of 100 squares, the filled ones are the chance it gives this answer.",
            source: `This ${noun}, as the model scored it.`,
            table: { head: ["Answer", "In 100"], rows: [[looks.problem, count], ["Something else", 100 - count]] },
          }}
        >
          {() => <Squares data={{ filled: count, color: context.colorOf(looks.key), filledLabel: looks.problem, emptyLabel: "say something else" }} />}
        </ChartCard>
      </Section>

      <Section title="3. Fixes get priced" line="Worth is what a fix is expected to keep safe, less what it costs. It is not money received.">
        <ChartCard
          empty={fixes.length ? null : "No fix was priced for this order."}
          words={{
            finding: fix ? `${fixName(words, fix)} is worth the most` : fixes.length ? "No fix is worth its cost" : looks.fine ? "No fix was needed" : "No fix was priced",
            shows: "What each fix is expected to be worth.",
            howToRead: "The longer the bar, the more the fix is expected to gain; a bar to the left costs more than it saves. The coloured bar is the one suggested.",
            source: `The fixes priced for this ${noun}.`,
            table: { head: ["Fix", "Worth, $"], rows: fixes.map((one) => [fixName(words, one), Math.round(one.delta_ev_usd * 100) / 100]) },
          }}
        >
          {() => (
            <BarRows
              format="usd"
              rows={fixes.slice(0, 5).map((one) => {
                const name = fixName(words, one);
                const isChosen = fix !== null && name === fixName(words, fix);
                return { id: name, label: name, value: one.delta_ev_usd, color: isChosen ? "series-1" : "series-none" };
              })}
            />
          )}
        </ChartCard>
      </Section>

      <Section title={isWaiting ? "4. It stops for your answer" : order.execution_status === "approved" || order.execution_status === "declined" ? "4. Answered" : "4. Nothing to ask you"} line={why ? `${why}.` : undefined}>
        {fix ? (
          <p className="max-w-prose text-base">
            {fixName(words, fix)}: expected to be worth {usdDelta(fix.delta_ev_usd)}.{costs ? ` ${costs}` : ""}
          </p>
        ) : null}
        {isWaiting ? (
          isDeclining ? (
            <div ref={declineForm}>
              <Correction context={context} decline pending={answer.pending} onSubmit={(label) => void decline(label)} onCancel={() => setIsDeclining(false)} />
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" pending={answer.pending} disabled={!fix} onClick={() => void answer.run(true)}>
                {approveLabel(fix?.direct_cost_usd ?? 0)}
              </Button>
              <span ref={declineOpener}>
                <Button variant="quiet" disabled={answer.pending} onClick={() => setIsDeclining(true)}>
                  No, decline it
                </Button>
              </span>
            </div>
          )
        ) : null}
        {answer.error ? <ErrorNote error={answer.error} /> : null}
        {!fix ? null : isWaiting ? (
          <div className="max-w-prose">
            <Messages decisionId={order.id} />
          </div>
        ) : order.execution_status === "approved" || order.execution_status === "auto_executed" ? (
          <Sent order={order} />
        ) : (
          <p className="max-w-prose text-base">Nothing was sent.</p>
        )}
      </Section>

      {isWaiting ? null : (
        <div ref={end} className="flex flex-col gap-4">
          <Section title="5. It learns" line={`Tell it what this ${noun} really was, and it keeps it as an example.`}>
            {taught ? (
              <p role="status" className="max-w-prose text-base">
                Saved as an example of “{taught}”.
              </p>
            ) : isTeaching ? (
              <div ref={teachForm}>
                <Correction context={context} pending={teach.pending} onSubmit={(label) => void teach.run(label)} onCancel={() => setIsTeaching(false)} />
              </div>
            ) : (
              <div ref={teachOpener}>
                <Button variant="quiet" onClick={() => setIsTeaching(true)}>
                  Say what it really was
                </Button>
              </div>
            )}
            {teach.error ? <ErrorNote error={teach.error} /> : null}
          </Section>
          <Section title="The whole story">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-base md:grid-cols-2">
              {[
                ["Came in", utcStamp(order.created_at)],
                [looks.fine ? "Looked" : "Looked wrong", `${looks.problem}, ${count} in 100`],
                ...(fixes.length ? [[fixes.length === 1 ? "The one fix" : `Best of ${fixes.length} fixes`, fix ? fixName(words, fix) : "None was worth its cost"]] : []),
              ].map(([term, value]) => (
                <div key={term} className="border-t py-2">
                  <dt className="text-dense text-muted">{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
              <div className="border-t py-2">
                <dt className="text-dense text-muted">Done</dt>
                <dd>
                  <StatusWord words={words} status={order.execution_status} />
                </dd>
              </div>
              <div className="border-t py-2">
                <dt className="text-dense text-muted">Learned</dt>
                <dd>{taught ? `Saved as an example of “${taught}”` : "Nothing was taught yet"}</dd>
              </div>
            </dl>
            <div>
              <Button variant="quiet" onClick={onAnother}>
                Watch another one
              </Button>
            </div>
          </Section>
        </div>
      )}
    </div>
  );
});
