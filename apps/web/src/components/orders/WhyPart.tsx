"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { useWhy } from "@/hooks/useOrderDetails";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { rescored, whyFinding } from "@/lib/findings/why";
import { columnName, valueText } from "@/lib/labels";

/** Real re-scores: the chance of trouble if one value alone were the usual one. */
export function WhyPart({ order, context }: { order: Decision; context: OrderContext }) {
  const why = useWhy(order);
  if (why.error) return <ErrorNote error={why.error} />;
  if (!why.data) return <Skeleton className="h-band" />;
  const { words } = context;
  const reasons = why.data.reasons.slice(0, 5).map((reason) => ({
    id: reason.column,
    name: columnName(words, reason.column),
    chanceIfUsual: reason.chance_bad_if_usual,
    note: `Now ${valueText(words, reason.column, reason.value)}, usually ${valueText(words, reason.column, reason.usual)}`,
  }));
  const since = rescored(1 - order.p_safe, why.data.chance_bad);
  const card = (
    <ChartCard
      empty={reasons.length === 0 ? "Every value is the usual one, so there is nothing to swap." : null}
      words={{
        finding: whyFinding(why.data.chance_bad, reasons),
        shows: "If this were usual, the chance of trouble would be…",
        howToRead: `One bar for each value made usual while the rest stays. A short bar means that value is what worries it. As it is, the chance is ${Math.round(why.data.chance_bad * 100)} in 100.`,
        source: `This ${words.noun.one}, scored again once for each value.`,
        table: { head: ["Value made usual", "Chance of trouble, in 100"], rows: reasons.map((reason) => [reason.name, Math.round(reason.chanceIfUsual * 100)]) },
      }}
    >
      {() => <BarRows rows={reasons.map((reason) => ({ id: reason.id, label: reason.name, value: reason.chanceIfUsual, note: reason.note }))} max={1} lead={reasons[0]?.id} format="chance" />}
    </ChartCard>
  );
  if (!since) return card;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-dense text-secondary">{since}</p>
      {card}
    </div>
  );
}
