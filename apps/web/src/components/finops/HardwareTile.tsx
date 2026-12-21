"use client";

import { TriangleAlert } from "lucide-react";
import { Chip } from "@/components/ui/Chip";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { Tile } from "@/components/ui/Tile";
import { cn } from "@/lib/cn";
import { hardwareRows } from "@/lib/finopsHardware";
import { useHealth } from "@/state/health";
import { useStream } from "@/state/stream";

export function HardwareTile() {
  const { health, error, loading } = useHealth();
  const { telemetry } = useStream().state;
  const rows = hardwareRows(health, telemetry);

  return (
    <Tile title="Hardware" scope={telemetry ? "latest scored batch" : undefined}>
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
            <div key={row.label} className="flex min-h-row items-center justify-between gap-4 border-b last:border-b-0">
              <dt className="shrink-0 text-dense text-secondary">{row.label}</dt>
              <dd className="flex min-w-0 items-center justify-end gap-2">
                {row.failover ? (
                  <Chip tone="warn" icon={TriangleAlert}>
                    Failover
                  </Chip>
                ) : null}
                {row.dot ? <StatusDot state={row.dot} /> : null}
                <span className={cn("min-w-0 break-words text-right", row.mono ? "font-mono text-dense" : "num text-base", "text-primary")}>{row.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Tile>
  );
}
