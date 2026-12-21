"use client";

import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/** One button for play, pause and replay; the two glyphs cross-fade in place. */
export function PlayPause({ running, finished, pending, onClick }: { running: boolean; finished: boolean; pending: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" pending={pending} onClick={onClick} aria-label={running ? "Pause stream" : finished ? "Replay stream" : "Play stream"} style={{ minWidth: 88 }}>
      <span className="relative inline-flex size-4 shrink-0" aria-hidden>
        <span className="icon-swap absolute inset-0 flex translate-x-px" data-active={!running}>
          <Icon as={Play} />
        </span>
        <span className="icon-swap absolute inset-0 flex" data-active={running}>
          <Icon as={Pause} />
        </span>
      </span>
      {running ? "Pause" : finished ? "Replay" : "Play"}
    </Button>
  );
}
