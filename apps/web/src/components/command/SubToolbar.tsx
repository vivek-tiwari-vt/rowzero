"use client";

import { PanelLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { KpiLine } from "./KpiLine";
import { ModeControl } from "./ModeControl";
import { PlayPause } from "./PlayPause";
import { ResetStream } from "./ResetStream";
import type { StreamControls } from "./useStreamControls";

interface Props {
  controls: StreamControls;
  railOpen: boolean;
  onRail: () => void;
}

/** Five controls at most: rail, play, burst, reset, mode. The figures sit on the right. */
export function SubToolbar({ controls, railOpen, onRail }: Props) {
  return (
    <div className="flex h-toolbar shrink-0 items-center justify-between gap-4 border-b bg-panel px-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" icon={PanelLeft} aria-label={railOpen ? "Hide policy panel" : "Show policy panel"} aria-expanded={railOpen} onClick={onRail} />
        <PlayPause running={controls.running} finished={controls.finished} pending={controls.pending} onClick={controls.playPause} />
        <Button variant="outline-warn" onClick={controls.burst}>
          Inject drift burst
        </Button>
        <ResetStream onReset={controls.reset} pending={controls.pending} />
      </div>
      <ModeControl />
      <KpiLine />
    </div>
  );
}
