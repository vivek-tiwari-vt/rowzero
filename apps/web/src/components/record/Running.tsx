"use client";

import { memo } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { UptimeBars } from "@/components/charts/UptimeBars";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { useParts } from "@/hooks/useParts";
import { CHART_HEIGHT } from "@/lib/charts";
import { partsFinding } from "@/lib/findings/record";
import { pct } from "@/lib/format";
import { uptimeRows } from "@/lib/record/shape";

/** Is each part answering? */
export const Running = memo(function Running({ changed }: { changed: string }) {
  const parts = useParts(changed);
  const rows = uptimeRows(parts.data ?? []);

  return (
    <Section title="Is everything running?" line="Each part is checked once a minute. Times are in UTC.">
      {parts.error && !parts.data ? (
        <LoadError error={parts.error} onRetry={parts.reload} />
      ) : (
        <ChartCard
          height={CHART_HEIGHT.mid}
          waiting={parts.data ? null : { kind: "rows", rows: 4 }}
          empty={parts.data && rows.length === 0 ? "Each part gets a row here once it is checked." : null}
          words={{
            finding: parts.data ? partsFinding(rows) : "",
            shows: "The last day of checks, one bar for each hour.",
            howToRead: "A full bar means every check in that hour passed. A hollow bar was not checked or not connected, which is not the same as down.",
            source: "Health checks of the last 24 hours, whatever stretch is chosen above.",
            table: {
              head: ["Part", "Now", "Checks passed in the last day, %"],
              rows: rows.map((row) => [row.label, row.state, row.passed === null ? "not checked" : pct(row.passed)]),
            },
          }}
        >
          {() => <UptimeBars rows={rows} />}
        </ChartCard>
      )}
    </Section>
  );
});
