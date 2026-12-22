"use client";

import { ChartCard } from "@/components/charts/ChartCard";
import { UptimeBars } from "@/components/charts/UptimeBars";
import { LoadError } from "@/components/ui/LoadError";
import { useStatus } from "@/hooks/useFront";
import { CHART_HEIGHT } from "@/lib/charts";
import { partsFinding } from "@/lib/findings/record";
import { pct } from "@/lib/format";
import { uptimeRows } from "@/lib/record/shape";

export function Status() {
  const parts = useStatus();
  const rows = uptimeRows(parts.data ?? []);
  if (parts.error && !parts.data) return <LoadError error={parts.error} onRetry={parts.reload} />;
  return (
    <ChartCard
      height={CHART_HEIGHT.high}
      waiting={parts.data ? null : { kind: "rows", rows: 4 }}
      empty={parts.data && rows.length === 0 ? "Each part gets a row here once it is checked." : null}
      words={{
        finding: parts.data ? partsFinding(rows) : "",
        shows: "The last day of checks, one bar for each hour.",
        howToRead: "A full bar means every check in that hour passed. A hollow bar was not checked, which is not the same as down.",
        source: "Health checks of the last 24 hours. Times are in UTC.",
        table: { head: ["Part", "Now", "Checks passed in the last day, %"], rows: rows.map((row) => [row.label, row.state, row.passed === null ? "not checked" : pct(row.passed)]) },
      }}
    >
      {() => <UptimeBars rows={rows} />}
    </ChartCard>
  );
}
