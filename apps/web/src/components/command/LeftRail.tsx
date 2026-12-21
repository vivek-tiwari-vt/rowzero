"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useGuideMark } from "@/hooks/useGuideMark";
import type { WorkspaceDetail } from "@/lib/api/types";
import { AnchorList } from "./AnchorList";
import { LeverList } from "./LeverList";
import { PolicyEditor } from "./PolicyEditor";

/** Policy, anchors and levers. It scrolls on its own; `detail` is null while the workspace loads. Given `onClose` it is the sheet's content and gets a close button. */
export function LeftRail({ detail, onClose }: { detail: WorkspaceDetail | null; onClose?: () => void }) {
  const mark = useGuideMark<HTMLDivElement>("anchors");
  return (
    <>
      {onClose ? (
        <div className="flex h-toolbar shrink-0 items-center justify-between border-b pl-4 pr-2">
          <h2 className="text-base font-semibold text-primary">Policy and anchors</h2>
          <Button variant="ghost" icon={X} aria-label="Close policy panel" onClick={onClose} />
        </div>
      ) : null}
      <div {...mark} className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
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
      </div>
    </>
  );
}
