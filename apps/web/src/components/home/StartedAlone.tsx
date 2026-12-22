import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision, Delivery } from "@/lib/api/types";
import { answerFor } from "@/lib/apps/apps";
import { usdDelta } from "@/lib/format";
import { fixOf } from "@/lib/labels";
import { inSentence } from "@/lib/orders/change";
import { orderTitle, orderWhen } from "@/lib/orders/describe";
import { decidedText } from "@/lib/orders/waiting";

interface Props {
  context: OrderContext;
  order: Decision;
  deliveries: readonly Delivery[];
  onOpen: (decisionId: string) => void;
}

/** One fix it started by itself: for which order, what was done, by which rule or limit, and what the app answered. */
export function StartedAlone({ context, order, deliveries, onOpen }: Props) {
  const { words } = context;
  const fix = order.executed_action;
  const answer = answerFor(deliveries, order.id);
  const done = Object.entries(fix?.changes ?? {}).map(([column, value], index) => (index ? inSentence : String)(fixOf(words, column, value).done));
  return (
    <li className="flex min-w-0 flex-col gap-1 border-t py-3">
      <button type="button" title={order.external_row_id} onClick={() => onOpen(order.id)} className="hit break-words rounded-sm text-left text-base font-medium text-primary hover:underline">
        {orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))}
      </button>
      <span className="text-micro text-muted">{orderWhen(words, order)}</span>
      {fix ? (
        <span className="break-words text-base text-primary">
          {done.join(" and ")}, expected to be worth <span className="num whitespace-nowrap">{usdDelta(fix.delta_ev_usd)}</span>
        </span>
      ) : null}
      <span className="text-dense text-secondary">{decidedText(order.decided_by, order.execution_status)}</span>
      {answer ? <span className="break-words text-dense text-secondary">{answer}</span> : null}
    </li>
  );
}
