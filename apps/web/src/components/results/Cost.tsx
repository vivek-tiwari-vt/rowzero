"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Treemap } from "@/components/charts/Treemap";
import { CHART_HEIGHT } from "@/lib/charts";
import { moneyFinding, moneyGroups } from "@/lib/findings/home";
import { asOne, flowOf, type Status } from "@/lib/findings/results";
import { usd } from "@/lib/format";
import { outcomeText, problemOf } from "@/lib/labels";
import { emptyText, type ResultsData } from "./shared";

/** Which problems cost the most: a box per problem, cut by what became of its orders. */
export function Cost({ data }: { data: ResultsData }) {
  const { context, insights, failed, onFilter } = data;
  const shown = data.without("problem", "status");
  const { words } = context;
  const { noun } = words;
  const groups = moneyGroups(flowOf(shown.points)).map((group) => ({
    id: group.problem,
    label: problemOf(words, group.problem).short,
    color: context.colorOf(group.problem),
    atStake: group.atStake,
    children: group.parts.map((part) => ({ id: `${group.problem} ${part.status}`, label: outcomeText(words, part.status).word, value: part.atStake, orders: part.orders })),
  }));
  const isWaiting = !insights && !failed;
  const { problem, status } = data.filter;
  const chosen =
    problem === undefined && status === undefined
      ? undefined
      : new Set(
          groups
            .filter((group) => problem === undefined || group.id === problem)
            .flatMap((group) => group.children.map((child) => child.id))
            .filter((id) => status === undefined || id.endsWith(` ${asOne(status)}`)),
        );

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "cells", rows: 3, columns: 4 } : null}
      empty={emptyText(data, groups.some((group) => group.atStake > 0), "A box appears for each problem that puts money at stake.")}
      legend={groups.map((group) => ({ label: group.label, color: group.color }))}
      words={{
        finding: isWaiting ? "" : moneyFinding(groups.map((group) => ({ name: group.label, atStake: group.atStake }))),
        shows: `Money at stake by problem, and what became of those ${noun.many}.`,
        howToRead: "The bigger a box, the more money. One colour is one problem. Choose a box to narrow the page to it.",
        source: `The stored ${noun.many} that may go wrong, of ${shown.points.length} shown.`,
        table: { head: ["Problem", "What became of them", noun.many, "At stake"], rows: groups.flatMap((group) => group.children.map((child) => [group.label, child.label, child.orders, usd(child.value)])) },
      }}
    >
      {(size) => (
        <Treemap
          groups={groups}
          format="usd"
          chosen={chosen}
          height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
          onPick={(id) => {
            const at = id.lastIndexOf(" "); // a problem's name may itself hold spaces
            onFilter({ problem: id.slice(0, at), status: id.slice(at + 1) as Status });
          }}
        />
      )}
    </ChartCard>
  );
}
