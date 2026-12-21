"use client";

import { X } from "lucide-react";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import type { ApiError } from "@/lib/api/errors";
import type { Decision, WorkspaceDetail } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { ForensicsTab } from "./ForensicsTab";
import { RescueTab } from "./RescueTab";

export type InspectorTab = "rescue" | "forensics";

const TABS = [
  { value: "rescue", label: "Rescue" },
  { value: "forensics", label: "Forensics" },
] as const;

interface Props {
  decision: Decision | null;
  detail: WorkspaceDetail | null;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  approve: ComponentProps<typeof RescueTab>["approve"];
  teachOpen: boolean;
  onTeach: () => void;
  forensics: { pendingId: string | null; failure: { id: string; error: ApiError } | null; run: (id: string) => Promise<unknown> };
  /** Below 1024 px the inspector is a sheet over the grid and gets a close button. */
  sheet: boolean;
  onClose: () => void;
}

export function Inspector({ decision, detail, tab, onTab, approve, teachOpen, onTeach, forensics, sheet, onClose }: Props) {
  return (
    <aside
      aria-label="Inspector"
      className={cn("flex w-inspector shrink-0 flex-col border-l bg-panel", sheet && "absolute inset-y-0 right-0 z-30 max-w-full shadow-float")}
    >
      <div className="flex shrink-0 items-center border-b pr-2">
        <Tabs items={TABS} value={tab} onChange={onTab} label="Inspector" className="flex-1 border-b-0 px-2" />
        {sheet ? <Button variant="ghost" icon={X} aria-label="Close inspector" onClick={onClose} /> : null}
      </div>
      <div role="tabpanel" aria-label={tab === "rescue" ? "Rescue" : "Forensics"} className="min-h-0 flex-1 overflow-y-auto p-4">
        {!detail ? (
          <div className="flex flex-col gap-3" aria-busy>
            <Skeleton className="h-6" />
            <Skeleton className="h-8" />
            <Skeleton className="h-row" />
          </div>
        ) : !decision ? (
          <EmptyState message="Select a row to see its rescue and run forensics." />
        ) : tab === "rescue" ? (
          <RescueTab decision={decision} detail={detail} approve={approve} teachOpen={teachOpen} onTeach={onTeach} />
        ) : (
          <ForensicsTab
            decision={decision}
            pending={forensics.pendingId === decision.id}
            failure={forensics.failure?.id === decision.id ? forensics.failure.error : null}
            onRun={() => void forensics.run(decision.id)}
          />
        )}
      </div>
    </aside>
  );
}
