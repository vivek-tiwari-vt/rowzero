"use client";

import { TriangleAlert } from "lucide-react";
import { Chip } from "@/components/ui/Chip";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import { engineState, isFailover } from "@/lib/engine";
import { ms } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { Health } from "@/lib/api/types";
import type { ApiError } from "@/lib/api/errors";
import { useStream } from "@/state/stream";

/** Visible only from 1180 px up; below it the dot and the latency carry the badge, and the dot's tooltip and name say the rest. */
const WIDE_ONLY = "hidden min-[1180px]:inline";

/** Engine, device and latency. The latest telemetry event wins; /health answers until one arrives. */
export function EngineBadge({ health, error, loading }: { health: Health | null; error: ApiError | null; loading: boolean }) {
  const { telemetry } = useStream().state;

  const engine = telemetry?.engine_used ?? health?.gpu_worker.engine_used ?? null;
  const device = telemetry?.gpu_device_name ?? health?.gpu_worker.device_name ?? null;
  const tier = telemetry?.tier ?? health?.gpu_worker.tier ?? null;

  if (!engine) {
    if (loading) return <Skeleton className="h-control w-badge" />;
    const text = error ? "API unreachable" : "No GPU worker";
    return (
      <span role="group" aria-label={`Engine: ${text}`} title={`Engine: ${text}`} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-base text-muted">
        <StatusDot state="hollow" />
        <span className={WIDE_ONLY}>{text}</span>
      </span>
    );
  }

  const state = engineState(engine);
  const name = `Engine: ${state.label}${device ? `, ${device}` : ""}${isFailover(tier) ? ", failover tier" : ""}`;
  return (
    <span role="group" aria-label={name} title={name} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-base">
      <StatusDot state={state.dot} />
      <span className={cn(WIDE_ONLY, state.verbatim ? "font-mono text-dense text-muted" : "font-medium text-primary")}>{state.label}</span>
      {device ? <span className="hidden text-secondary min-[1440px]:inline">{device}</span> : null}
      {telemetry ? <span className="num text-primary">{ms(telemetry.gpu_inference_ms)}</span> : null}
      {isFailover(tier) ? (
        <Chip tone="warn" icon={TriangleAlert} className="hidden min-[1180px]:inline-flex">
          Failover
        </Chip>
      ) : null}
    </span>
  );
}
