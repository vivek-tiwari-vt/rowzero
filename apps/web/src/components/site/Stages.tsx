"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Flow } from "@/components/charts/Flow";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { Insights } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { pct } from "@/lib/format";
import type { IndustryWords } from "@/lib/labels";
import { capital } from "@/lib/labels/text";
import { orderStages, stagesFinding } from "@/lib/orderStages";

interface Props {
  insights: Insights | null;
  context: OrderContext | null;
  /** The industry's noun, known before the data, so no word changes when it lands. */
  noun: IndustryWords["noun"];
  source: string;
}

/** Every order, from coming in to what was done about it. */
export function Stages({ insights, context, noun, source }: Props) {
  const stages = insights && context ? orderStages(insights.flow, context.words) : null;
  const rows = stages ? stages.nodes.slice(1).map((node) => [node.label, stages.edges.find((edge) => edge.target === node.id)?.value ?? 0] as const) : [];
  return (
    <ChartCard
      height={CHART_HEIGHT.high}
      waiting={stages ? null : { kind: "rows", rows: 4 }}
      empty={stages && !stages.arrived ? "Nothing has come in yet. Each one will be drawn here as it is checked." : null}
      words={{
        finding: stages && context ? (stagesFinding(stages, context.words.noun) ?? "") : "",
        shows: `Every ${noun.one} so far, from coming in to what was done about it.`,
        howToRead: `A thicker band is more ${noun.many}. Follow a band to the right to see where they went.`,
        source,
        table: { head: ["What happened", capital(noun.many), "Share of all"], rows: rows.map(([label, orders]) => [label, orders, pct(orders / (stages?.arrived || 1))]) },
      }}
    >
      {(size) => (stages ? <Flow nodes={stages.nodes} edges={stages.edges} height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.high} /> : null)}
    </ChartCard>
  );
}
