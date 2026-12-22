"use client";

import { useState } from "react";
import { ChanceBar } from "@/components/data/ChanceBar";
import { Correction } from "@/components/data/Correction";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useAnswer } from "@/hooks/useAnswer";
import { useCountUp } from "@/hooks/useCountUp";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OrderContext } from "@/hooks/useOrderContext";
import { useTried } from "@/hooks/useTried";
import type { Decision } from "@/lib/api/types";
import { usdDelta } from "@/lib/format";
import { columnName, problemOf, valueText } from "@/lib/labels";
import { changeSentence, inSentence, shownAnswers } from "@/lib/orders/change";
import { fixName, looksOf } from "@/lib/orders/describe";
import { learnt } from "@/lib/orders/learnt";
import { refusal } from "@/lib/roles";
import { useAccount } from "@/state/account";
import { useStream } from "@/state/stream";
import { ValueControl } from "./ValueControl";

/** Move a value and see what it would have made of the order. Nothing here changes the order itself. */
export function ChangePart({ order, context }: { order: Decision; context: OrderContext }) {
  const { words } = context;
  const own = order.masked_payload;
  const { changes, set, putBack, asked, tried, error } = useTried(order.workspace_slug, own);
  const { teach } = useAnswer();
  const [teaching, setTeaching] = useState(false);
  const { decisions } = useStream().state;
  const refused = refusal(useAccount().data, "approve");
  const form = useFocusOnOpen<HTMLDivElement>(teaching);
  const [buttons, focusSoon] = useFocusSoon<HTMLDivElement>();
  const close = () => {
    focusSoon("[data-teach]");
    setTeaching(false);
  };

  const columns = context.columns.filter((column) => (column.kind === "numeric" || column.kind === "categorical") && !column.pii_masked && own[column.name] != null && column.name in words.columns);
  const changed = Object.keys(changes).length > 0;
  const now = changed ? tried : null;

  const before = looksOf(words, order, context.safe);
  const after = now ? looksOf(words, { execution_status: now.baseline.is_risky ? "awaiting_approval" : "no_action", predicted_class: now.baseline.predicted_class, class_probabilities: now.baseline.class_probabilities }, context.safe) : null;
  const fix = now ? now.recommended_action : order.recommended_action;
  const worth = useCountUp<HTMLSpanElement>(fix?.delta_ev_usd ?? 0, usdDelta);
  const chances = now?.baseline.class_probabilities ?? order.class_probabilities;
  const classes = shownAnswers(context.classes, order.class_probabilities, chances, after && now ? (after.fine ? now.baseline.predicted_class : after.key) : null);
  const sentence = after ? changeSentence(Object.entries(asked).map(([column, value]) => `${inSentence(columnName(words, column))} at ${valueText(words, column, value)}`), before, after) : "";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-dense text-muted">Nothing here changes the {words.noun.one} itself.</p>
      <div className="flex flex-col gap-2 border-b pb-3">
        <p className="text-dense font-medium">Looks like</p>
        {classes.map((name) => (
          <ChanceBar key={name} name={problemOf(words, name).name} share={chances[name] ?? 0} before={now ? (order.class_probabilities[name] ?? 0) : undefined} color={context.colorOf(name)} />
        ))}
        <p className="flex justify-between gap-2 text-base">
          <span className="min-w-0 break-words text-secondary">{fix ? fixName(words, fix) : "No fix worth it"}</span>
          {fix ? <span ref={worth} className="num shrink-0 font-medium">{usdDelta(fix.delta_ev_usd)}</span> : null}
        </p>
        <p role="status" className="text-base text-primary">
          {sentence}
        </p>
        {error ? <ErrorNote error={error} /> : null}
      </div>
      {columns.map((column) => (
        <ValueControl
          key={column.name}
          column={column}
          context={context}
          own={own[column.name]}
          value={changes[column.name] ?? own[column.name]}
          seen={decisions.flatMap((decision) => (typeof decision.masked_payload[column.name] === "number" ? [decision.masked_payload[column.name] as number] : []))}
          onChange={(value) => set(column.name, value)}
        />
      ))}
      <div ref={buttons}>
        {teaching ? (
          <div ref={form}>
            <Correction
              context={context}
              pending={teach.pending}
              onCancel={close}
              onSubmit={async (label) => {
                if (await teach.run(order.id, label)) close();
              }}
            />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" disabled={!changed} onClick={putBack}>
              Put back
            </Button>
            <Button data-teach disabled={refused !== null} onClick={() => setTeaching(true)}>
              Teach it this
            </Button>
          </div>
        )}
      </div>
      {refused ? <p className="text-dense text-secondary">{refused}</p> : null}
      {teach.error ? <ErrorNote error={teach.error} /> : null}
      {teach.data ? (
        <p role="status" className="text-dense text-secondary">
          {learnt(teach.data)}
        </p>
      ) : null}
    </div>
  );
}
