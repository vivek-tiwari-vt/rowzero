import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";

/** Ordinary orders in one line, with a dot for each on a strip by its money. */
export function FoldRow({ orders, open, context, onToggle }: { orders: readonly Decision[]; open: boolean; context: OrderContext; onToggle: () => void }) {
  const most = Math.max(1, ...orders.map((order) => order.value_at_risk_usd));
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-full w-full items-center gap-3 text-left text-dense text-secondary hover:text-primary">
      <Icon as={ChevronRight} className={cn("shrink-0 transition-transform", open && "rotate-90")} />
      <span className="truncate">
        {orders.length} ordinary {context.words.noun.many}, {usd(orders.reduce((sum, order) => sum + order.value_at_risk_usd, 0))} in all
      </span>
      <span aria-hidden className="relative ml-auto h-2 w-18 shrink-0 border-b border-strong sm:w-badge">
        {orders.map((order) => (
          <span key={order.id} className="absolute bottom-0 size-dot -translate-x-1/2 translate-y-1/2 rounded-full bg-series-none" style={{ left: `${Math.max(0, order.value_at_risk_usd / most) * 100}%` }} />
        ))}
      </span>
    </button>
  );
}
