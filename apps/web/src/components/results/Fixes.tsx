"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Slope } from "@/components/charts/Slope";
import { CardRow } from "@/components/ui/CardRow";
import { CHART_HEIGHT, type ColorKey } from "@/lib/charts";
import { bestFixes, bringsIn, costFinding, fixFinding } from "@/lib/findings/results";
import { usd } from "@/lib/format";
import { fixOf } from "@/lib/labels";
import { emptyText, type ResultsData } from "./shared";

/** Which fix is worth it: what each is expected to be worth, and that against what it costs. Over every stored order. */
export function Fixes({ data }: { data: ResultsData }) {
  const { context, insights, failed } = data;
  const { words } = context;
  const { noun } = words;
  // The same number and colour in both cards, so a name is written once.
  const fixes = bestFixes(insights?.fixes ?? []).map((fix, index) => ({
    number: String(index + 1),
    color: `series-${index + 1}` as ColorKey,
    id: JSON.stringify(fix.changes),
    name: Object.entries(fix.changes)
      .map(([column, value]) => fixOf(words, column, value).name)
      .map((name, at) => (at ? name.charAt(0).toLowerCase() + name.slice(1) : name))
      .join(" and "),
    worth: fix.worth_usd,
    cost: fix.cost_usd,
    best: fix.suggested,
  }));
  const isWaiting = !insights && !failed;
  const empty = emptyText(data, fixes.length > 0, `A fix appears once it has been the best one for ${/^[aeiou]/i.test(noun.one) ? "an" : "a"} ${noun.one}.`);
  const source = `Every stored ${noun.one}. Each figure is the average over the ${noun.many} where that fix was the best one.`;

  return (
    <CardRow>
      <ChartCard
        waiting={isWaiting ? { kind: "rows", rows: 4 } : null}
        empty={empty}
        words={{
          finding: isWaiting ? "" : fixFinding(fixes),
          shows: "What a fix is expected to be worth each time it is the best one.",
          howToRead: "The longer a bar, the more the fix is expected to be worth, after its cost.",
          source,
          table: { head: ["Fix", `Best for so many ${noun.many}`, "Expected worth each time"], rows: fixes.map((fix) => [`${fix.number}. ${fix.name}`, fix.best, usd(fix.worth, 2)]) },
        }}
      >
        {() => <BarRows rows={fixes.map((fix) => ({ id: fix.id, label: `${fix.number}. ${fix.name}`, color: fix.color, value: fix.worth, note: `Best for ${fix.best} ${fix.best === 1 ? noun.one : noun.many}` }))} format="usd" height={CHART_HEIGHT.mid} />}
      </ChartCard>
      <ChartCard
        waiting={isWaiting ? { kind: "line" } : null}
        empty={empty}
        words={{
          finding: isWaiting ? "" : costFinding(fixes),
          shows: "What each fix costs, against what it is expected to bring in. The numbers are the fixes in the chart of what each is worth.",
          howToRead: "Colours match that chart too. The right side is what the fix is expected to bring in before its cost is taken off. The steeper the line, the more is left after it.",
          source,
          table: { head: ["Fix", "Costs", "Brings in", "Left after the cost"], rows: fixes.map((fix) => [`${fix.number}. ${fix.name}`, usd(fix.cost, 2), usd(bringsIn(fix), 2), usd(fix.worth, 2)]) },
        }}
      >
        {() => <Slope rows={fixes.map((fix) => ({ id: fix.id, label: `${fix.number}.`, name: fix.name, color: fix.color, before: fix.cost, after: bringsIn(fix) }))} beforeLabel="Costs" afterLabel="Brings in" format="usd" />}
      </ChartCard>
    </CardRow>
  );
}
