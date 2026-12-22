"use client";

import { useMemo } from "react";
import { Sparkline } from "@/components/charts/old/Sparkline";
import { Odometer } from "@/components/ui/Odometer";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Decision, WorkspaceKpis } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { kpiSeries, type SeriesPoint } from "@/lib/chartData";
import { integer, usd } from "@/lib/format";

const WINDOW = 48;

interface TileProps {
  label: string;
  figure: string;
  points: readonly SeriesPoint[];
  format: (value: number) => string;
  emphasised?: boolean;
  hint?: string;
}

function KpiTile({ label, figure, points, format, emphasised = false, hint }: TileProps) {
  return (
    <section title={hint} data-testid={`kpi-${label.toLowerCase().replaceAll(" ", "-")}`} className="flex min-w-0 flex-col rounded-lg border bg-panel p-2 shadow-tile">
      <h3 className="truncate text-dense text-secondary">{label}</h3>
      <Odometer value={figure} className={cn("text-title", emphasised ? "font-semibold text-accent-text" : "font-medium text-primary")} />
      <div className="mt-1">
        <Sparkline
          points={points}
          caption={`Running total, last ${points.length} rows`}
          format={format}
          label={`${label}, running total over the last ${points.length} rows`}
          height={18}
          live
          empty="No rows yet"
        />
      </div>
    </section>
  );
}

/** The 2 by 2 KPI block: the API's four totals as figures, each with a running-total sparkline over the loaded rows. */
export function KpiTiles({ kpis, decisions }: { kpis: WorkspaceKpis | null; decisions: readonly Decision[] }) {
  const series = useMemo(() => kpiSeries(decisions, WINDOW), [decisions]);
  if (!kpis) {
    return (
      <div className="grid grid-cols-2 gap-2" style={{ gridTemplateRows: "repeat(2, minmax(0, 1fr))" }} aria-busy>
        {Array.from({ length: 4 }, (_, at) => (
          <Skeleton key={at} className="h-full rounded-lg" />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2" style={{ gridTemplateRows: "repeat(2, minmax(0, 1fr))" }}>
      <KpiTile label="Rows scored" figure={integer(kpis.rows_scored)} points={series.rowsScored} format={(value) => integer(value)} />
      <KpiTile label="At risk" figure={integer(kpis.risky_rows)} points={series.atRisk} format={(value) => integer(value)} />
      <KpiTile label="Executed" figure={integer(kpis.actions_executed)} points={series.executed} format={(value) => integer(value)} />
      <KpiTile
        label="Net value saved"
        figure={usd(kpis.net_value_saved_usd)}
        points={series.netSaved}
        format={(value) => usd(value)}
        emphasised
        hint="The expected value of the actions marked executed. Nothing is sent to an outside system."
      />
    </div>
  );
}
