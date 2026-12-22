import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Decision } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { fixName, looksOf } from "@/lib/orders/describe";

/** Every fix priced for the order, the chosen one in colour. */
export function OrderFixes({ order, context }: { order: Decision; context: OrderContext }) {
  const { words } = context;
  const fix = order.recommended_action;
  const fixes = [...order.priced_fixes].sort((a, b) => b.delta_ev_usd - a.delta_ev_usd);
  const looks = looksOf(words, order, context.safe);
  return (
    <ChartCard
      empty={fixes.length ? null : "No fix was priced for this order."}
      words={{
        finding: fix ? `${fixName(words, fix)} is worth the most` : fixes.length ? "No fix is worth its cost" : looks.fine ? "No fix was needed" : "No fix was priced",
        shows: "What each fix is expected to be worth.",
        howToRead: "Worth is what a fix is expected to keep safe, less what it costs; it is not money received. The coloured bar is the one suggested.",
        source: `The fixes priced for this ${words.noun.one}.`,
        table: { head: ["Fix", "Worth, $"], rows: fixes.map((one) => [fixName(words, one), Math.round(one.delta_ev_usd * 100) / 100]) },
      }}
    >
      {() => (
        <BarRows
          fills
          format="usd"
          height={CHART_HEIGHT.mid}
          rows={fixes.slice(0, 5).map((one) => {
            const name = fixName(words, one);
            return { id: name, label: name, value: one.delta_ev_usd, color: fix !== null && name === fixName(words, fix) ? "series-1" : "series-none" };
          })}
        />
      )}
    </ChartCard>
  );
}
