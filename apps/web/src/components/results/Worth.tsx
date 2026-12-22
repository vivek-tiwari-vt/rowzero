"use client";

import { AreaTrend } from "@/components/charts/AreaTrend";
import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { StretchRoom } from "@/components/charts/StretchReading";
import { CHART_HEIGHT } from "@/lib/charts";
import { worthFinding, worthReading, worthSoFar } from "@/lib/findings/results";
import { usd, utcMs } from "@/lib/format";
import { momentRows, placeMoments, type Moment } from "@/lib/layout/moments";
import { emptyText, stamped, type ResultsData } from "./shared";

/** "Is it paying off?": expected worth so far, one point per order, with what happened pinned above it. */
export function Worth({ data, moments, onOpen }: { data: ResultsData; moments: readonly Moment[]; onOpen: (id: string) => void }) {
  const { context, insights, failed, shown } = data;
  const { noun } = context.words;
  const worth = worthSoFar(shown.points);
  const labels = shown.numbers.map(String);
  const placed = placeMoments(moments, shown.points.map((point) => utcMs(point.created_at)));
  const isWaiting = !insights && !failed;

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "line" } : null}
      room={<StretchRoom hasPins />}
      empty={emptyText(data, worth.length > 0, `The line starts with the first ${noun.one}.`)}
      words={{
        finding: isWaiting ? "" : worthFinding(shown.points, noun),
        shows: `Expected worth of the fixes started, added up ${noun.one} by ${noun.one}. Expected, not money received.`,
        howToRead: "The higher the line, the more the fixes started so far are expected to be worth. A flat stretch had no fix started. Drag across it to read one part.",
        source: `${shown.points.length} stored ${noun.many}, numbered in the order they came in.`,
        table: {
          head: [noun.one, "Expected worth so far"],
          rows: [...labels.map((label, index) => [label, usd(worth[index]!)]), ...momentRows(stamped(placed), 2)],
        },
      }}
    >
      {(size) => (
        <AreaTrend
          labels={labels}
          series={{ id: "worth", label: "Expected worth so far", color: "series-1", values: worth }}
          format="usd"
          height={size === "full" ? FULL_HEIGHT : CHART_HEIGHT.mid}
          reading={worthReading(shown, noun)}
          moments={placed}
          onPick={(label) => {
            const point = shown.points[labels.indexOf(label)];
            if (point) onOpen(point.decision_id);
          }}
        />
      )}
    </ChartCard>
  );
}
