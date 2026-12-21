"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import { StatusDot } from "@/components/ui/StatusDot";
import type { Health } from "@/lib/api/types";
import { modelShort } from "@/lib/format";

/** Visible only from 1180 px up; below it the dot alone stays, and its tooltip and name say what it is. */
const WIDE_ONLY = "hidden min-[1180px]:inline";
/** A hairline sets the badge apart from the engine badge before it, so two dots never read as one. */
const SET_APART = "inline-flex h-4 shrink-0 items-center gap-2 whitespace-nowrap border-l border-strong pl-2 text-base min-[1180px]:pl-4";

export function TokenFactoryBadge({ health, loading }: { health: Health | null; loading: boolean }) {
  if (!health) return loading ? <Skeleton className="h-control w-badge" /> : null;

  const factory = health.nebius_token_factory;
  if (!factory.connected) {
    return (
      <span role="group" aria-label="Token Factory: not connected" title="Token Factory: not connected" className={`${SET_APART} text-muted`}>
        <StatusDot state="hollow" />
        <span className={WIDE_ONLY}>Token Factory not connected</span>
      </span>
    );
  }
  const models = [factory.fast_model, factory.reasoning_model].filter((id): id is string => id !== null).map(modelShort);
  const name = ["Token Factory: connected", ...models].join(", ");
  return (
    <span role="group" aria-label={name} title={name} className={SET_APART}>
      <StatusDot state="nebius" />
      <span className={`${WIDE_ONLY} text-secondary`}>Token Factory</span>
      {models.length > 0 ? <span className="hidden font-mono text-dense text-primary min-[1440px]:inline">{models.join(" / ")}</span> : null}
    </span>
  );
}
