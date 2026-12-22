"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { UptimeBars } from "@/components/charts/UptimeBars";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useStatus } from "@/hooks/useFront";
import { CHART_HEIGHT } from "@/lib/charts";
import { pct } from "@/lib/format";
import { dayParts, PART_WOULD, statusFinding } from "@/lib/front";
import { uptimeRows } from "@/lib/record/shape";

export function Status() {
  const parts = useStatus();
  const rows = uptimeRows(dayParts(parts.data ?? [], Date.now()));
  const unconnected = (parts.data ?? []).filter((part) => part.state === "not_connected");
  if (parts.error && !parts.data) return <LoadError error={parts.error} onRetry={parts.reload} />;
  return (
    <div className="flex flex-col gap-6">
      <ChartCard
        height={CHART_HEIGHT.high}
        waiting={parts.data ? null : { kind: "rows", rows: 4 }}
        empty={parts.data && rows.length === 0 ? "Each part gets a row here once it is checked." : null}
        words={{
          finding: parts.data ? statusFinding(rows) : "",
          shows: "The last day of checks, one bar for each hour.",
          howToRead: "A full bar means every check in that hour passed. A hollow bar was not checked, which is not the same as down.",
          source: "Health checks of the last 24 hours. Times are in UTC.",
          table: { head: ["Part", "Now", "Checks passed in the last day, %"], rows: rows.map((row) => [row.label, row.state, row.passed === null ? "not checked" : pct(row.passed)]) },
        }}
      >
        {() => <UptimeBars rows={rows} />}
      </ChartCard>
      {unconnected.length ? (
        <Section title="Not connected" line="These need a key. Nothing is wrong with them.">
          <ul>
            {unconnected.map((part) => (
              <li key={part.part} className="border-t py-2 text-base text-secondary">
                <span className="font-medium text-primary">{rows.find((row) => row.id === part.part)?.label}</span>. {PART_WOULD[part.part]}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
