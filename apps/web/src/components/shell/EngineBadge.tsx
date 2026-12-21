"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { engineState } from "@/lib/engine";
import { ms } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { Health } from "@/lib/api/types";
import type { ApiError } from "@/lib/api/errors";
import { useStream } from "@/state/stream";

/** Engine, device and latency. The latest telemetry event wins; /health answers until one arrives. */
export function EngineBadge({ health, error, loading }: { health: Health | null; error: ApiError | null; loading: boolean }) {
  const { telemetry } = useStream().state;

  const engine = telemetry?.engine_used ?? health?.gpu_worker.engine_used ?? null;
  const device = telemetry?.gpu_device_name ?? health?.gpu_worker.device_name ?? null;

  if (!engine) {
    if (loading) return <Skeleton className="h-control w-badge" />;
    return (
      <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-base text-muted">
        <StatusDot state="hollow" />
        {error ? "API unreachable" : "No GPU worker"}
      </span>
    );
  }

  const state = engineState(engine);
  return (
    <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-base" title={engine}>
      <StatusDot state={state.dot} />
      <span className={cn(state.verbatim ? "font-mono text-dense text-muted" : "font-medium text-primary")}>{state.label}</span>
      {device ? <span className="hidden text-secondary min-[1440px]:inline">{device}</span> : null}
      {telemetry ? <span className="num text-primary">{ms(telemetry.gpu_inference_ms)}</span> : null}
    </span>
  );
}
