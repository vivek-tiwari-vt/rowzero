"use client";

import { CostSection } from "./CostSection";
import { DrillSection } from "./DrillSection";
import { HardwareSection } from "./HardwareSection";

/** `/finops`: three settings-style rows separated by space and a hairline. */
export function FinOps() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex flex-col gap-8 p-6">
        <HardwareSection />
        <CostSection />
        <DrillSection />
      </div>
    </div>
  );
}
