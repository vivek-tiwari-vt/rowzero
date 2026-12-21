"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import type { Health } from "@/lib/api/types";
import { modelShort } from "@/lib/format";

export function TokenFactoryBadge({ health, loading }: { health: Health | null; loading: boolean }) {
  if (!health) return loading ? <Skeleton className="h-control w-badge" /> : null;

  const factory = health.nebius_token_factory;
  if (!factory.connected) {
    return (
      <span className="hidden shrink-0 items-center gap-2 whitespace-nowrap text-base text-muted min-[1280px]:inline-flex">
        <StatusDot state="hollow" />
        Token Factory not connected
      </span>
    );
  }
  return (
    <span className="hidden shrink-0 items-center gap-2 whitespace-nowrap text-base min-[1280px]:inline-flex">
      <StatusDot state="nebius" />
      <span className="text-secondary">Token Factory</span>
      <span className="hidden font-mono text-dense text-primary min-[1440px]:inline">
        {factory.fast_model ? modelShort(factory.fast_model) : "none"}
        {factory.reasoning_model ? ` / ${modelShort(factory.reasoning_model)}` : ""}
      </span>
    </span>
  );
}
