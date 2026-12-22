"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Flow } from "@/components/charts/Flow";
import { CHART_HEIGHT, type FlowNode } from "@/lib/charts";
import { asOne, flowFinding, flowOf, outcomeColor, type Status } from "@/lib/findings/results";
import { outcomeText, problemOf } from "@/lib/labels";
import { emptyText, type ResultsData } from "./shared";

/** Where every order went: came in, what it looked like, what became of it. */
export function Journey({ data }: { data: ResultsData }) {
  const { context, insights, failed, onFilter } = data;
  const shown = data.without("problem", "status");
  const { problem: picked, status } = data.filter;
  const { words } = context;
  const { noun } = words;
  const links = flowOf(shown.points);
  const node = (id: string): FlowNode => {
    if (id === "arrived") return { id, stage: 0, label: "Came in", color: "series-none" };
    if (id === "fine") return { id, stage: 1, label: "Fine", color: "series-none" };
    if (id.startsWith("problem:")) {
      const problem = id.slice("problem:".length);
      return { id, stage: 1, label: problemOf(words, problem).short, color: context.colorOf(problem) };
    }
    return { id, stage: 2, label: outcomeText(words, id as Status).word, color: outcomeColor(id as Status) };
  };
  const nodes = [...new Set(links.flatMap((link) => [link.source, link.target]))].map(node);
  const names = new Map(nodes.map((one) => [one.id, one.label]));
  const isWaiting = !insights && !failed;
  const chosen = picked !== undefined ? `problem:${picked}` : status === "no_action" ? "fine" : status && asOne(status);

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "cells", rows: 4, columns: 3 } : null}
      height={CHART_HEIGHT.high}
      fills
      empty={emptyText(data, links.length > 0, `Ribbons appear as ${noun.many} come in.`)}
      words={{
        finding: isWaiting ? "" : flowFinding(shown.points, noun),
        shows: `Every ${noun.one}: what it looked like, and what became of it.`,
        howToRead: `The wider a ribbon, the more ${noun.many} took that way. Choose a block to narrow the page to it.`,
        source: `${shown.points.length} stored ${noun.many}.`,
        table: { head: ["From", "To", noun.many], rows: links.map((link) => [names.get(link.source)!, names.get(link.target)!, link.orders]) },
      }}
    >
      {(size) => (
        <Flow
          nodes={nodes}
          edges={links.map((link) => ({ source: link.source, target: link.target, value: link.orders }))}
          height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.high}
          chosen={chosen}
          fills={size !== "full"}
          // A block counts every order that went through it, so picking one lets go of the other choice.
          onPick={(id) =>
            onFilter({
              problem: id.startsWith("problem:") ? id.slice("problem:".length) : undefined,
              status: id === "fine" ? "no_action" : id === "arrived" || id.startsWith("problem:") ? undefined : (id as Status),
            })
          }
        />
      )}
    </ChartCard>
  );
}
