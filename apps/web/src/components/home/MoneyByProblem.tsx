import { memo } from "react";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Treemap } from "@/components/charts/Treemap";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Insights } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { moneyFinding, moneyGroups } from "@/lib/findings/home";
import { usd } from "@/lib/format";
import { outcomeText, problemOf } from "@/lib/labels";

interface Props {
  context: OrderContext;
  insights: Insights | null;
  failed: boolean;
  onOpen: () => void;
}

/** Where the money is: a box per problem, cut by what became of its orders. */
export const MoneyByProblem = memo(function MoneyByProblem({ context, insights, failed, onOpen }: Props) {
  const { words } = context;
  const { noun } = words;
  const groups = moneyGroups(insights?.flow ?? []).map((group) => ({
    id: group.problem,
    label: problemOf(words, group.problem).short,
    color: context.colorOf(group.problem),
    atStake: group.atStake,
    children: group.parts.map((part) => ({ id: `${group.problem} ${part.status}`, label: outcomeText(words, part.status).word, value: part.atStake, orders: part.orders })),
  }));
  const isWaiting = !insights && !failed;
  // While waiting, the problems the business knows hold the legend's place.
  const legend = isWaiting
    ? context.classes.filter((one) => !context.safe.includes(one)).map((one) => ({ label: problemOf(words, one).short, color: context.colorOf(one) }))
    : groups.map((group) => ({ label: group.label, color: group.color }));

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "cells", rows: 3, columns: 4 } : null}
      empty={isWaiting || groups.some((group) => group.atStake > 0) ? null : insights ? `A box appears for each problem that puts money at stake.` : "The figures could not be loaded."}
      legend={legend}
      words={{
        finding: isWaiting ? "" : failed ? "Where the money is" : moneyFinding(groups.map((group) => ({ name: group.label, atStake: group.atStake }))),
        shows: `Money at stake by problem, and what became of those ${noun.many}.`,
        howToRead: "The bigger a box, the more money. One colour is one problem; its boxes say what became of the money.",
        source: `Every stored ${noun.one} that may go wrong.`,
        table: {
          head: ["Problem", "What became of them", noun.many, "At stake"],
          rows: groups.flatMap((group) => group.children.map((child) => [group.label, child.label, child.orders, usd(child.value)])),
        },
      }}
    >
      {(size) => <Treemap groups={groups} format="usd" height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid} onPick={onOpen} />}
    </ChartCard>
  );
});
