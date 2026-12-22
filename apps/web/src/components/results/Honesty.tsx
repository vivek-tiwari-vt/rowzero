"use client";

import { ChartCard, FULL_HEIGHT } from "@/components/charts/ChartCard";
import { HonestyLine } from "@/components/charts/HonestyLine";
import { honestyFinding, honestyPoints } from "@/lib/findings/results";
import { pct } from "@/lib/format";
import { emptyText, type ResultsData } from "./shared";

/** How honest its certainty is, over the orders whose outcome is known. */
export function Honesty({ data }: { data: ResultsData }) {
  const { context, insights, failed, onFilter } = data;
  const { noun } = context.words;
  const bins = insights?.certainty ?? [];
  const points = honestyPoints(bins);
  const known = insights?.known_outcomes ?? 0;
  const isWaiting = !insights && !failed;

  return (
    <ChartCard
      waiting={isWaiting ? { kind: "line" } : null}
      empty={emptyText(data, points.some((point) => point.count > 0), `A dot appears once an outcome is known.`)}
      words={{
        finding: isWaiting ? "" : honestyFinding(bins),
        shows: "When it says 80, is it right 80 times in 100?",
        howToRead: "A dot on the dashed line was right exactly as often as it said. Below the line it was too sure. Bigger dots stand for more outcomes.",
        source: `${known} of ${insights?.orders ?? 0} stored ${noun.many} have a known outcome.`,
        table: { head: ["It said", "It was right", "Known outcomes"], rows: points.map((point) => [pct(point.said), point.was === null ? "not measured" : pct(point.was), point.count]) },
      }}
    >
      {(size) => (
        <HonestyLine
          points={points}
          height={size === "full" ? FULL_HEIGHT : undefined}
          chosen={bins.findIndex((bin) => bin.from_share === data.filter.sure?.from)}
          onPick={(at) => {
            const bin = bins[at];
            // The last range holds "certain" too.
            if (bin) onFilter({ sure: { from: bin.from_share, to: bin.to_share >= 1 ? 1.01 : bin.to_share } });
          }}
        />
      )}
    </ChartCard>
  );
}
