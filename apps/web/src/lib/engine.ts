export type EngineDot = "nvidia" | "warn" | "hollow";

export interface EngineState {
  dot: EngineDot;
  label: string;
  degraded: boolean;
  /** True for an engine name we do not know: it is shown as received, in mono. */
  verbatim: boolean;
}

const KNOWN = new Map<string, EngineState>([
  ["kumo-tlp+kumo-tabular-large-cuda", { dot: "nvidia", label: "NVIDIA GPU", degraded: false, verbatim: false }],
  ["kumo-tabular-small-cpu", { dot: "warn", label: "CPU failover, degraded", degraded: true, verbatim: false }],
  ["cpu-dev-fallback", { dot: "hollow", label: "Dev fallback", degraded: true, verbatim: false }],
]);

/** Keyed on `engine_used` and nothing else. An unknown label shows as itself, muted. */
export function engineState(engineUsed: string): EngineState {
  return KNOWN.get(engineUsed) ?? { dot: "hollow", label: engineUsed, degraded: false, verbatim: true };
}
