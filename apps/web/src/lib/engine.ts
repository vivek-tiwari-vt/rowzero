export type EngineDot = "nvidia" | "nvidia-ring" | "hollow";

export interface EngineState {
  dot: EngineDot;
  label: string;
  /** True for an engine name we do not know: it is shown as received, in mono. */
  verbatim: boolean;
}

const KNOWN = new Map<string, EngineState>([
  ["kumo-tlp+kumo-tabular-large-cuda", { dot: "nvidia", label: "NVIDIA GPU", verbatim: false }],
  ["kumo-tabular-small-cpu", { dot: "nvidia-ring", label: "Kumo Tabular, CPU", verbatim: false }],
  ["cpu-dev-fallback", { dot: "hollow", label: "Dev fallback", verbatim: false }],
]);

/** Keyed on `engine_used` and nothing else. An unknown label shows as itself, muted. */
export function engineState(engineUsed: string): EngineState {
  return KNOWN.get(engineUsed) ?? { dot: "hollow", label: engineUsed, verbatim: true };
}

/** A failover is the worker running on a tier other than `primary`; a missing tier says nothing. */
export const isFailover = (tier: string | null | undefined): boolean => typeof tier === "string" && tier !== "primary";
