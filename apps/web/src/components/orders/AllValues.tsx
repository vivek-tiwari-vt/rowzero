import { ValueStrip } from "@/components/data/ValueStrip";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { columnName, valueText } from "@/lib/labels";

/** Every value of the order, numbers with their strip. */
export function AllValues({ order, context }: { order: Decision; context: OrderContext }) {
  return (
    <dl className="flex flex-col">
      {Object.entries(order.masked_payload).map(([column, value]) => {
        const usual = context.usual.find((shape) => shape.column === column);
        return (
          <div key={column} className="flex min-h-row items-center gap-3 text-dense">
            <dt className="min-w-0 flex-1 break-words text-secondary">{columnName(context.words, column)}</dt>
            {typeof value === "number" && usual?.low != null && usual.high != null ? <dd><ValueStrip value={value} low={usual.low} high={usual.high} /></dd> : null}
            <dd className="num min-w-0 max-w-menu break-words text-right text-primary">{valueText(context.words, column, value)}</dd>
          </div>
        );
      })}
    </dl>
  );
}
