"use client";

import { ChevronDown, ChevronUp, PanelLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useGuideMark } from "@/hooks/useGuideMark";
import { cn } from "@/lib/cn";
import { useStream } from "@/state/stream";
import { KpiLine } from "./KpiLine";
import { ModeControl } from "./ModeControl";
import { PlayPause } from "./PlayPause";
import { ResetStream } from "./ResetStream";
import type { StreamControls } from "./useStreamControls";

interface Props {
  controls: StreamControls;
  railOpen: boolean;
  onRail: () => void;
  overviewOpen: boolean;
  onOverview: () => void;
}

/** The live dot, Play or Pause, Inject drift burst, Reset stream, the mode, and the Overview toggle. The totals print here while the band is closed. */
export function SubToolbar({ controls, railOpen, onRail, overviewOpen, onOverview }: Props) {
  const { connection } = useStream().state;
  const mark = useGuideMark<HTMLDivElement>("stream");
  const live = controls.running && connection === "open";
  return (
    <div className="flex h-toolbar shrink-0 items-center justify-between gap-4 border-b bg-panel px-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" icon={PanelLeft} aria-label={railOpen ? "Hide policy panel" : "Show policy panel"} aria-expanded={railOpen} onClick={onRail} />
        <span role="status" className="inline-flex items-center" title={live ? "Rows are arriving" : "Stream is not running"}>
          <span aria-hidden className={cn("inline-block size-dot rounded-full", live ? "live-dot bg-safe" : "border border-muted")} />
          <span className="sr-only">{live ? "Rows are arriving" : "Stream is not running"}</span>
        </span>
        <div {...mark} className="flex items-center gap-2">
          <PlayPause running={controls.running} finished={controls.finished} pending={controls.pending} onClick={controls.playPause} />
          <Button variant="outline-warn" onClick={controls.burst}>
            Inject drift burst
          </Button>
          <ResetStream onReset={controls.reset} pending={controls.pending} />
        </div>
      </div>
      <ModeControl />
      <div className="flex items-center gap-4">
        {overviewOpen ? null : <KpiLine />}
        <Button variant="ghost" icon={overviewOpen ? ChevronUp : ChevronDown} aria-expanded={overviewOpen} aria-controls="overview" onClick={onOverview}>
          Overview
        </Button>
      </div>
    </div>
  );
}
