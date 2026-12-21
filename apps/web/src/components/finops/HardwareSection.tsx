"use client";

import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { useHealth } from "@/hooks/useHealth";
import { cn } from "@/lib/cn";
import { hardwareRows } from "@/lib/finopsHardware";
import { useStream } from "@/state/stream";
import { FinOpsSection } from "./FinOpsSection";

export function HardwareSection() {
  const { health, error, loading } = useHealth();
  const { telemetry } = useStream().state;
  const rows = hardwareRows(health, telemetry);

  return (
    <FinOpsSection title="Hardware" description="What is scoring rows, from the health report and the latest scored batch.">
      {error && !health ? <ErrorNote error={error} /> : null}
      {loading && rows.length === 0 ? (
        <div className="flex flex-col gap-1" aria-busy>
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-row" />
          ))}
        </div>
      ) : (
        <dl className="flex flex-col">
          {rows.map((row) => (
            <div key={row.label} className="flex min-h-row items-baseline gap-4 border-b py-1">
              <dt className="w-1/3 shrink-0 text-base text-secondary">{row.label}</dt>
              <dd className="flex min-w-0 items-center gap-2 break-words">
                {row.dot ? <StatusDot state={row.dot} /> : null}
                <span className={cn("num min-w-0", row.mono ? "font-mono text-dense text-primary" : "text-base text-primary")}>{row.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </FinOpsSection>
  );
}
