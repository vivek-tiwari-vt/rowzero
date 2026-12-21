"use client";

import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useFinopsDrill } from "@/hooks/useFinopsDrill";
import { DrillResult } from "./DrillResult";
import { FinOpsSection } from "./FinOpsSection";

export function DrillSection() {
  const drill = useFinopsDrill();
  return (
    <FinOpsSection
      title="Preemption drill"
      description="Writes the anchors to the object store, drops the worker's state and reloads it from the checkpoint."
    >
      <div>
        <Button variant="primary" pending={drill.pending} onClick={() => void drill.run()}>
          Simulate preemption
        </Button>
      </div>
      {drill.error ? <ErrorNote error={drill.error} /> : null}
      {drill.data ? <DrillResult drill={drill.data} /> : null}
    </FinOpsSection>
  );
}
