"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { StackedAreas } from "@/components/charts/StackedAreas";
import { StretchRoom } from "@/components/charts/StretchReading";
import { CHART_HEIGHT } from "@/lib/charts";
import { joinSmallRest, OUTCOMES, outcomeSeries, outcomesFinding, runsOf, spanOf } from "@/lib/findings/results";
import { formatAs, utcMs } from "@/lib/format";
import { momentRows, placeMoments, type Moment } from "@/lib/layout/moments";
import { emptyText, stamped, type ResultsData } from "./shared";

/** What became of the orders, group after group. */
export function Outcomes({ data, moments }: { data: ResultsData; moments: readonly Moment[] }) {
  const { context, insights, failed } = data;
  // The outcomes are the layers here, so picking one must not leave a chart of 100% of it.
  const shown = data.without("status");
  const { noun } = context.words;
  const runs = joinSmallRest(runsOf(shown));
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
      height={CHART_HEIGHT.mid}
      empty={emptyText(data, shown.points.length > 0, `Layers appear as ${noun.many} come in.`)}
      words={{
        finding: isWaiting ? "" : outcomesFinding(shown.points, noun),
        shows: `What became of the ${noun.many}, in groups by the number each came in with.`,
        howToRead: `Each layer is one outcome; its thickness is the share of that group’s ${noun.many} that ended that way. Drag across it to average a part.`,
        source: `${shown.points.length} stored ${noun.many}.`,
        table: { head: [noun.many, ...series.map((entry) => entry.label)], rows: [...runs.map((run, index) => [run.label, ...series.map((entry) => formatAs("percent", entry.values[index] ?? null))]), ...momentRows(stamped(placed), series.length + 1)] },
      }}
    >
      {(size) => (
        // The reading keeps the three rows of all six outcomes, so the card is as tall before the figures and after a pick.
        <div className="[&_.reading>dl]:min-h-[65px]">
          <StackedAreas
            labels={labels}
            series={series}
            format="percent"
            moments={placed}
            height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
            reading={{
              kind: "level",
              step: "group",
              over: { counts: runs.map((run) => run.points.length), one: noun.one, many: noun.many },
              span: (from, to) => spanOf(noun, runs[from]!.first, runs[to]!.last),
            }}
          />
        </div>
      )}
    </ChartCard>
  );
}
