import type { OrderContext } from "@/hooks/useOrderContext";
import { reading } from "@/lib/labels";
import { standOut, type Standout } from "@/lib/orders/standout";
import { ValueStrip } from "./ValueStrip";

const hasStrip = ({ value, usual }: Standout) => typeof value === "number" && usual.low != null && usual.high != null;

/** Not the order's money, which its title says. Those with a picture first, so a first line is never indented under nothing. */
export const standoutsOf = (row: Record<string, unknown>, context: OrderContext) =>
  standOut(row, context.usual.filter((shape) => shape.column !== context.amount), context.shares).sort((a, b) => Number(hasStrip(b)) - Number(hasStrip(a)));

/** What is unusual about an order: up to two values in words, numbers with their strip. `single` shows one and names all on hover. */
export function Standouts({ row, context, single = false }: { row: Record<string, unknown>; context: OrderContext; single?: boolean }) {
  const found = standoutsOf(row, context).map((entry) => ({ ...entry, words: reading(context.words, entry.column, entry.value) }));
  if (found.length === 0) return <span className="text-dense text-muted">{context.usual.length ? "Nothing unusual" : "\u00a0"}</span>;
  const all = found.map((entry) => entry.words).join(", ");
  return (
    <span className="flex min-w-0 flex-col">
      {found.slice(0, single ? 1 : found.length).map((entry) => {
        const { column, value, usual, words } = entry;
        return (
        <span key={column} className="flex min-w-0 items-center gap-2 text-dense text-secondary">
          {hasStrip(entry) ? <ValueStrip value={value as number} low={usual.low!} high={usual.high!} /> : <span aria-hidden className="w-18 shrink-0" />}
          <span className="truncate" title={single ? all : words}>
            {words}
          </span>
        </span>
        );
      })}
    </span>
  );
}
