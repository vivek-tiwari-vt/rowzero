"use client";

import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";

export const ANCHOR_BUDGETS = [4, 8, 16, 32].map((value) => ({ value, label: String(value) }));

interface Props {
  workspace: string | null;
  anchors: number;
  onAnchors: (value: number) => void;
  zeroDay: boolean;
  onZeroDay: (value: boolean) => void;
  running: boolean;
  onRun: () => void;
  onStop: () => void;
}

/** One row. `Run benchmark` is the screen's only filled button. */
export function ArenaControls({ workspace, anchors, onAnchors, zeroDay, onZeroDay, running, onRun, onStop }: Props) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-panel px-4 py-2 md:h-toolbar md:flex-nowrap md:py-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
        <span className="truncate text-base font-medium text-primary">{workspace ?? "Loading workspace"}</span>
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-dense text-muted">Anchor budget</span>
          <SegmentedControl label="Anchor budget" options={ANCHOR_BUDGETS} value={anchors} onChange={onAnchors} disabled={running} />
        </div>
        <Switch checked={zeroDay} onChange={onZeroDay} disabled={running}>
          Include zero-day shift
        </Switch>
      </div>
      <div className="flex items-center gap-2">
        {running ? (
          <Button variant="ghost" onClick={onStop}>
            Stop
          </Button>
        ) : null}
        <Button variant="primary" pending={running} onClick={onRun}>
          Run benchmark
        </Button>
      </div>
    </div>
  );
}
