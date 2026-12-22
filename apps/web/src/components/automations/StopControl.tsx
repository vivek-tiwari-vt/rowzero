"use client";

import { OctagonX } from "lucide-react";
import { Button } from "@/components/ui/Button";

/** The switch that stops everything. What it means is said under the page's title. */
export function StopControl({ isStopped, disabled, pending, onToggle }: { isStopped: boolean; disabled: boolean; pending: boolean; onToggle: () => void }) {
  return (
    <Button variant={isStopped ? "quiet" : "outline-warn"} icon={isStopped ? undefined : OctagonX} pending={pending} disabled={disabled} onClick={onToggle}>
      {isStopped ? "Start again" : "Stop everything"}
    </Button>
  );
}
