"use client";

import { memo } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { Bubbles } from "@/components/charts/Bubbles";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { ErrorNote } from "@/components/ui/ErrorNote";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { ApiError } from "@/lib/api/errors";
import type { Insights } from "@/lib/api/types";
import { CHART_HEIGHT } from "@/lib/charts";
import { riskFinding, troubleFinding } from "@/lib/findings/orders";
import { integer, usd } from "@/lib/format";
import { problemOf, rowName } from "@/lib/labels";
import { FINE, isChoosing, matches, type Chosen } from "@/lib/orders/filter";
import { useWorkspace } from "@/state/workspace";

interface Props {
  context: OrderContext;
  insights: Insights | null;
  error: ApiError | null;
  onRetry: () => void;
  chosen: Chosen;
  onBox: (ids: string[] | null) => void;
  onProblem: (problem: string) => void;
  onOpen: (id: string) => void;
}

/** "Every order by money and risk" beside "What kind of trouble"; choosing in one dims or recounts the other. */
export const OrderCharts = memo(function OrderCharts({ context, insights, error, onRetry, chosen, onBox, onProblem, onOpen }: Props) {
  const limit = useWorkspace().detail?.policy.risk_threshold;
  if (!insights && error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <ErrorNote error={error} />
        <Button variant="quiet" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  const { words } = context;
  const { noun } = words;
  const points = insights?.points ?? [];
  const inDots = points.filter((point) => chosen.dots === null || chosen.dots.has(point.decision_id));
  const problems = (insights?.problems ?? []).map(({ problem }) => {
    const mine = inDots.filter((point) => point.problem === problem);
    return { id: problem, name: problemOf(words, problem).short, orders: mine.length, atStake: mine.reduce((sum, point) => sum + point.at_stake_usd, 0) };
  });
  const bubbles = points.map((point) => ({
    id: point.decision_id,
    x: point.chance_bad,
    y: point.at_stake_usd,
    size: Math.max(0, point.worth_usd ?? 0),
    color: context.colorOf(point.problem === FINE ? "" : point.problem),
    label: rowName(words, point.external_row_id),
  }));
  const dimmed = isChoosing(chosen) ? new Set(points.filter((point) => matches(chosen, point.decision_id, point.problem)).map((point) => point.decision_id)) : undefined;
  const source = `Every stored ${noun.one}: ${points.length} of them.${points.length > 300 ? " The dots show the 300 largest." : ""}`;
  const counted = chosen.dots ? `The ${inDots.length} chosen ${noun.many}, out of ${points.length} stored.` : source;
  const empty = points.length === 0 ? `Each ${noun.one} becomes a dot here as it arrives.` : null;

  return (
    <CardRow>
      <ChartCard
        height={CHART_HEIGHT.mid}
        empty={empty}
        waiting={insights ? null : { kind: "cells" }}
        words={{
          finding: insights ? riskFinding(points, noun) : "",
          shows: `Every ${noun.one} by money and risk.`,
          howToRead: `Right is more likely to go wrong, up is more money; the line marks 50 in 100. The title counts every ${noun.one} ${limit === undefined ? "it flagged" : `with a chance of ${Math.round(limit * 100)} in 100 or more, the limit this business acts on`}, as Home does. A bigger dot has a fix worth more. Drag a box over dots to see them in the table.`,
          source,
          table: { head: [noun.id, "Chance of going wrong, in 100", "At stake, $"], rows: points.map((point) => [rowName(words, point.external_row_id), Math.round(point.chance_bad * 100), Math.round(point.at_stake_usd)]) },
        }}
      >
        {(size) => (
          <Bubbles
            points={bubbles}
            xLabel="Chance of going wrong, in 100"
            yLabel="At stake"
            sizeLabel="Fix is worth"
            xFormat="chance"
            yFormat="usd"
            sizeFormat="usd"
            xLine={0.5}
            height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
            chosen={dimmed}
            onBox={onBox}
            onPick={onOpen}
          />
        )}
      </ChartCard>
      <ChartCard
        height={CHART_HEIGHT.mid}
        empty={problems.length === 0 ? "Each kind of trouble gets a bar here once one is found." : null}
        waiting={insights ? null : { kind: "rows" }}
        words={{
          finding: insights ? troubleFinding(problems, noun, chosen.dots ? inDots.length : undefined) : "",
          shows: `What kind of trouble${chosen.dots ? " among the chosen dots" : ""}, by count and dollars at stake.`,
          howToRead: `One bar for each problem. The longer, the more ${noun.many}. Choose a bar to filter the table; choose it again to let go.`,
          source: counted,
          table: { head: ["Problem", noun.many, "At stake, $"], rows: problems.map((row) => [row.name, row.orders, Math.round(row.atStake)]) },
        }}
      >
        {(size) => (
          <BarRows
            rows={problems.map((row) => ({ id: row.id, label: row.name, value: row.orders, color: context.colorOf(row.id), figure: `${integer(row.orders)} · ${usd(row.atStake)}` }))}
            fills
            format="count"
            chosen={chosen.problem === null ? undefined : new Set([chosen.problem])}
            height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
            onPick={onProblem}
          />
        )}
      </ChartCard>
    </CardRow>
  );
});
