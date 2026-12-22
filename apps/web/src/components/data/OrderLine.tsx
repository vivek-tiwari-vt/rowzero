import { memo } from "react";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { bestFix, looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";
import { ChanceBar } from "./ChanceBar";
import { Standouts } from "./Standouts";
import { StatusWord } from "./StatusWord";
import { UnusualSteps } from "./UnusualSteps";

interface Props {
  order: Decision;
  context: OrderContext;
  onOpen?: (id: string) => void;
  chosen?: boolean;
}

/** One order as a few lines: what it is, what stands out, what it looks like, what to do. Nothing but the strips is lost on a phone. */
export const OrderLine = memo(function OrderLine({ order, context, onOpen, chosen = false }: Props) {
  const { words } = context;
  const looks = looksOf(words, order, context.safe);
  const best = bestFix(words, order);
  return (
    <button
      type="button"
      onClick={() => onOpen?.(order.id)}
      aria-current={chosen || undefined}
      className={cn("flex w-full min-w-0 flex-col gap-1 rounded-md px-2 py-3 text-left hover:bg-subtle", chosen && "bg-accent-soft")}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block break-words text-base font-medium text-primary">{orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column))}</span>
          <span className="block text-micro text-muted" title={order.external_row_id}>
            {orderWhen(words, order)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <UnusualSteps score={order.ood_score} threshold={context.threshold} />
          <StatusWord words={words} status={order.execution_status} />
        </span>
      </span>
      {looks.fine ? <span className="text-dense text-muted">Fine</span> : <ChanceBar name={looks.problem} share={looks.share} color={context.colorOf(looks.key)} />}
      <Standouts row={order.masked_payload} context={context} />
      {best ? (
        <span className="flex w-full justify-between gap-2 text-dense">
          <span className="min-w-0 break-words text-secondary">{best.name}</span>
          <span className="num shrink-0 font-medium text-primary">{best.worth}</span>
        </span>
      ) : null}
    </button>
  );
});
