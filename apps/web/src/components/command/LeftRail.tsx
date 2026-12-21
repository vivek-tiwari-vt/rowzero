"use client";

import { Skeleton } from "@/components/ui/Skeleton";
import type { WorkspaceDetail } from "@/lib/api/types";
import { AnchorList } from "./AnchorList";
import { LeverList } from "./LeverList";
import { PolicyEditor } from "./PolicyEditor";

/** Policy, anchors and levers. It scrolls on its own; `detail` is null while the workspace loads. */
export function LeftRail({ detail }: { detail: WorkspaceDetail | null }) {
  return (
    <aside aria-label="Policy and anchors" className="flex w-rail shrink-0 flex-col gap-6 overflow-y-auto border-r bg-panel p-4">
      {detail ? (
        <>
          <PolicyEditor detail={detail} />
          <AnchorList detail={detail} />
          <LeverList detail={detail} />
        </>
      ) : (
        <div className="flex flex-col gap-3" aria-busy>
          <Skeleton className="h-6" />
          <Skeleton className="h-8" />
          <Skeleton className="h-row" />
          <Skeleton className="h-row" />
          <Skeleton className="h-row" />
        </div>
      )}
    </aside>
  );
}
