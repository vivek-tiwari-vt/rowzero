import type { PreemptionDrill } from "./api/types.ts";

export interface DrillStep {
  label: string;
  ms: number;
  /** Share of the longest of the total and the steps, 0 to 1. */
  fraction: number;
}

export function drillSteps(drill: Pick<PreemptionDrill, "flush_ms" | "restore_ms" | "refit_ms" | "recovery_ms">): { steps: DrillStep[]; totalMs: number } {
  const raw = [
    { label: "Flush anchors to the object store", ms: drill.flush_ms },
    { label: "Restore from the checkpoint", ms: drill.restore_ms },
    { label: "Refit the model", ms: drill.refit_ms },
  ];
  const scale = Math.max(drill.recovery_ms, ...raw.map((step) => step.ms));
  return {
    steps: raw.map((step) => ({ ...step, fraction: scale > 0 ? step.ms / scale : 0 })),
    totalMs: drill.recovery_ms,
  };
}
