"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { integer, usd } from "@/lib/format";
import { useStream } from "@/state/stream";

/**
 * The four totals on one line, printed in the toolbar while the overview band is closed. From 1536 px all four; from 1180 px
 * only the last, which is emphasised; below that none, because the toolbar has no room.
 */
export function KpiLine() {
  const { kpis } = useStream().state;
  if (!kpis) return <Skeleton className="hidden h-4 w-menu min-[1180px]:block" />;
  const pairs = [
    { label: "Rows scored", figure: integer(kpis.rows_scored) },
    { label: "At risk", figure: integer(kpis.risky_rows) },
    { label: "Executed", figure: integer(kpis.actions_executed) },
  ];
  return (
    <dl className="hidden items-baseline gap-4 whitespace-nowrap min-[1180px]:flex">
      {pairs.map((pair) => (
        <div key={pair.label} className="hidden items-baseline gap-2 min-[1536px]:flex">
          <dt className="text-dense text-muted">{pair.label}</dt>
          <dd className="num text-base text-secondary">{pair.figure}</dd>
        </div>
      ))}
      <div className="flex items-baseline gap-2" title="The expected value of the actions marked executed. Nothing is sent to an outside system.">
        <dt className="text-dense text-muted">Net value saved</dt>
        <dd className="num text-base font-semibold text-accent-text">{usd(kpis.net_value_saved_usd)}</dd>
      </div>
    </dl>
  );
}
