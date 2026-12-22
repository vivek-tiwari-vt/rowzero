import type { OrderContext } from "@/hooks/useOrderContext";
import { reading } from "@/lib/labels";
import { standOut } from "@/lib/orders/standout";
import { ValueStrip } from "./ValueStrip";

export const standoutsOf = (row: Record<string, unknown>, context: OrderContext) => standOut(row, context.usual, context.shares);

/** What is unusual about an order: up to two values in words, numbers with their strip. `single` shows one and names all on hover. */
export function Standouts({ row, context, single = false }: { row: Record<string, unknown>; context: OrderContext; single?: boolean }) {
  const found = standoutsOf(row, context).map((entry) => ({ ...entry, words: reading(context.words, entry.column, entry.value) }));
  if (found.length === 0) return <span className="text-dense text-muted">{context.usual.length ? "Nothing unusual" : "\u00a0"}</span>;
  const all = found.map((entry) => entry.words).join(", ");
  return (
    <span className="flex min-w-0 flex-col">
      {found.slice(0, single ? 1 : found.length).map(({ column, value, usual, words }) => (
        <span key={column} className="flex min-w-0 items-center gap-2 text-dense text-secondary">
          {typeof value === "number" && usual.low != null && usual.high != null ? <ValueStrip value={value} low={usual.low} high={usual.high} /> : <span aria-hidden className="w-18 shrink-0" />}
          <span className="truncate" title={single ? all : words}>
            {words}
          </span>
        </span>
      ))}
    </span>
  );
}
