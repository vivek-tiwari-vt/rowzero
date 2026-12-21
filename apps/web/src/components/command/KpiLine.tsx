"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { integer, usd } from "@/lib/format";
import { useStream } from "@/state/stream";

/** Four label-and-figure pairs on one line. Only the last is emphasised. */
export function KpiLine() {
  const { kpis } = useStream().state;
  if (!kpis) return <Skeleton className="h-4 w-menu" />;
  const pairs = [
    { label: "Rows scored", figure: integer(kpis.rows_scored) },
    { label: "At risk", figure: integer(kpis.risky_rows) },
    { label: "Executed", figure: integer(kpis.actions_executed) },
  ];
  return (
    <dl className="flex items-baseline gap-4 whitespace-nowrap">
      {pairs.map((pair) => (
        <div key={pair.label} className="hidden items-baseline gap-2 min-[1280px]:flex">
          <dt className="text-dense text-muted">{pair.label}</dt>
          <dd className="num text-base text-secondary">{pair.figure}</dd>
        </div>
      ))}
      <div className="flex items-baseline gap-2" title="The expected value of the actions marked executed. Nothing is sent to an outside system.">
        <dt className="text-dense text-muted">Net value saved</dt>
        <dd className="num text-base font-semibold text-primary">{usd(kpis.net_value_saved_usd)}</dd>
      </div>
    </dl>
  );
}
