import { ChartCard } from "@/components/charts/ChartCard";
import { SpendBar } from "@/components/charts/SpendBar";
import type { Spending } from "@/lib/api/types";
import { dailyFinding, dailyLimits, isUsedUp, money, spentMoney } from "@/lib/own-ai/cost";

/** What the language models may cost in one day, and what of it is used. */
export function DailyLimits({ spending }: { spending: Spending | null }) {
  const all = spending ? dailyLimits(spending) : [];
  // Less than half a cent left is shown as the limit reached, so the bar and the heading agree.
  const shown = all.map((one) => ({ ...one, used: isUsedUp(one) ? one.limit : one.used }));
  return (
    <ChartCard
      height={186}
      waiting={spending ? null : { kind: "rows", rows: 3 }}
      words={{
        finding: spending ? dailyFinding(all) : "",
        shows: "What the AIs that read and write may cost each day, and what is used today.",
        howToRead: "Each bar fills as money is spent. The dark line is that day's limit.",
        source: "This server's own count of its calls, since 00:00 UTC.",
        table: { head: ["For", "Used today", "Daily limit"], rows: shown.map((one) => [one.label, spentMoney(one.used), money(one.limit)]) },
      }}
    >
      {() => (
        <ul className="flex flex-col gap-3">
          {shown.map((one) => (
            <li key={one.name}>
              <p className="text-dense font-medium">
                {one.label}
                {one.aside ? <span className="font-normal text-muted">, {one.aside}</span> : null}
              </p>
              {one.limit > 0 ? <SpendBar label={one.label} used={one.used} limit={one.limit} /> : <p className="text-dense text-muted">Switched off.</p>}
              {isUsedUp(one) ? <p className="text-dense text-warn">It is back at 00:00 UTC.</p> : null}
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}
