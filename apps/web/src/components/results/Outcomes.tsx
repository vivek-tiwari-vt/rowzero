"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { StackedAreas } from "@/components/charts/StackedAreas";
import { StretchRoom } from "@/components/charts/StretchReading";
import { CHART_HEIGHT } from "@/lib/charts";
import { OUTCOMES, outcomeSeries, outcomesFinding, runsOf, spanOf } from "@/lib/findings/results";
import { utcMs } from "@/lib/format";
import { momentRows, placeMoments, type Moment } from "@/lib/layout/moments";
import { emptyText, stamped, type ResultsData } from "./shared";

/** The row of names under the plot, which more than four layers always have. */
const LEGEND = 28;

/** What became of the orders, group after group. */
export function Outcomes({ data, moments }: { data: ResultsData; moments: readonly Moment[] }) {
  const { context, insights, failed, shown } = data;
  const { noun } = context.words;
  const runs = runsOf(shown);
  const series = outcomeSeries(runs, context.words);
  const labels = runs.map((run) => run.label);
  // Each group stands at the time of its middle order.
  const first = shown.cut[0];
  const placed = placeMoments(moments, runs.map((run) => utcMs(run.at)), first && utcMs(first.created_at));
  const isWaiting = !insights && !failed;

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "line" } : null}
      room={<StretchRoom lines={OUTCOMES.length} hasPins />}
      height={CHART_HEIGHT.mid + LEGEND}
      empty={emptyText(data, shown.points.length > 0, `Layers appear as ${noun.many} come in.`)}
      words={{
        finding: isWaiting ? "" : outcomesFinding(shown.points, noun),
        shows: `What became of the ${noun.many}, in groups by the number each came in with.`,
        howToRead: `Each layer is one outcome; its thickness is how many ${noun.many} of that group ended that way. Drag across it to total a part.`,
        source: `${shown.points.length} stored ${noun.many}.`,
        table: { head: [noun.many, ...series.map((entry) => entry.label)], rows: [...runs.map((run, index) => [run.label, ...series.map((entry) => entry.values[index]!)]), ...momentRows(stamped(placed), series.length + 1)] },
      }}
    >
      {(size) => (
        <StackedAreas
          labels={labels}
          series={series}
          format="count"
          moments={placed}
          height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
          reading={{
            kind: "amount",
            step: "group",
            over: { counts: runs.map((run) => run.points.length), one: noun.one, many: noun.many },
            span: (from, to) => spanOf(noun, runs[from]!.first, runs[to]!.last),
          }}
        />
      )}
    </ChartCard>
  );
}
