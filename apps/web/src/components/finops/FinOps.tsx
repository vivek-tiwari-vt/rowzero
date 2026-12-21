"use client";

import { CostTile } from "./CostTile";
import { DrillTile } from "./DrillTile";
import { HardwareTile } from "./HardwareTile";
import { LatencyTile } from "./LatencyTile";

/** `/finops`: what is scoring, how fast, what it costs, and whether it survives preemption. */
export function FinOps() {
  return (
    <div className="h-full overflow-y-auto bg-canvas p-4">
      <div className="grid grid-cols-1 gap-4 min-[1024px]:grid-cols-2">
        <HardwareTile />
        <LatencyTile />
        <CostTile />
        <DrillTile />
      </div>
    </div>
  );
}
