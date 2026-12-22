import { ChanceBar } from "@/components/data/ChanceBar";
import { Standouts } from "@/components/data/Standouts";
import { StatusWord } from "@/components/data/StatusWord";
import { UnusualSteps } from "@/components/data/UnusualSteps";
import { memo } from "react";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { problemOf } from "@/lib/labels";
import type { ColumnKey } from "@/lib/orders/columns";
import { bestFix, looksOf, orderTitle, orderWhen } from "@/lib/orders/describe";

interface Props {
  order: Decision;
  context: OrderContext;
  compact: boolean;
  /** The columns there is room for, as their keys. */
  columns: string;
  onOpen: (id: string) => void;
}

/** The cells of one order. */
export const OrderRow = memo(function OrderRow({ order, context, compact, columns, onOpen }: Props) {
  const { words } = context;
  const has = (key: ColumnKey) => columns.split(" ").includes(key);
  const looks = looksOf(words, order, context.safe);
  const best = bestFix(words, order);
  const title = orderTitle(words, order, context.columns, context.levers.map((lever) => lever.column));
  return (
    <>
      <span role="cell" className="min-w-0">
        <button type="button" onClick={() => onOpen(order.id)} title={`${title} (${order.external_row_id})`} className="flex w-full min-w-0 flex-col rounded-sm text-left">
          <span className="w-full truncate text-dense font-medium text-primary">{title}</span>
          {compact ? null : <span className="text-micro text-muted">{orderWhen(words, order)}</span>}
        </button>
      </span>
      {has("standout") ? (
        <span role="cell" className="min-w-0 overflow-hidden">
          <Standouts row={order.masked_payload} context={context} single={compact} />
        </span>
      ) : null}
      <span role="cell" className="min-w-0">
        {looks.fine ? <span className="text-dense text-muted">Fine</span> : <ChanceBar name={problemOf(words, looks.key).short} full={looks.problem} share={looks.share} color={context.colorOf(looks.key)} />}
      </span>
      {has("unusual") ? (
        <span role="cell" className="pl-4">
          <UnusualSteps score={order.ood_score} threshold={context.threshold} />
        </span>
      ) : null}
      {has("fix") ? (
        <span role="cell" className="flex min-w-0 flex-col items-end text-right">
          {best ? (
            <>
              {compact ? null : (
                <span className="w-full truncate text-micro text-secondary" title={best.name}>
                  {best.name}
                </span>
              )}
              <span className="num text-dense font-medium text-primary" title={best.name}>
                {best.worth}
              </span>
            </>
          ) : null}
        </span>
      ) : null}
      <span role="cell" className="min-w-0 pl-4">
        <StatusWord words={words} status={order.execution_status} />
      </span>
    </>
  );
});
