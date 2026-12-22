import type { OrderContext } from "@/hooks/useOrderContext";
import { useScrollToChosen } from "@/hooks/useScrollToChosen";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { cssVar } from "@/lib/palette";
import { bestFix, looksOf, orderTitle } from "@/lib/orders/describe";

/** One line of the waiting list: what it is, what may be wrong, what a yes is worth. */
export function InboxItem({ order, context, chosen, place, onChoose }: { order: Decision; context: OrderContext; chosen: boolean; place: number; onChoose: () => void }) {
  const looks = looksOf(context.words, order, context.safe);
  const best = bestFix(context.words, order);
  const ref = useScrollToChosen<HTMLButtonElement>(chosen, place);
  return (
    <button ref={ref} type="button" onClick={onChoose} aria-current={chosen || undefined} title={order.external_row_id} className={cn("flex w-full flex-col gap-1 rounded-md px-2 py-2 text-left hover:bg-subtle", chosen && "bg-accent-soft")}>
      <span className="flex w-full justify-between gap-2 text-dense">
        <span className="min-w-0 break-words font-medium text-primary">{orderTitle(context.words, order, context.columns, context.levers.map((lever) => lever.column))}</span>
        {best ? <span className="num shrink-0 text-secondary">{best.worth}</span> : null}
      </span>
      <span className="flex items-center gap-2 text-dense text-secondary">
        <span aria-hidden className="size-dot shrink-0 rounded-full" style={{ background: cssVar(context.colorOf(looks.key)) }} />
        <span className="min-w-0 break-words">{looks.problem}</span>
      </span>
    </button>
  );
}
