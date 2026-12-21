/** Lower band edge of the spec; the upper edge is the workspace policy's `ood_threshold`, which comes from the API. */
export const OOD_WATCH = 0.55;

export type OodBand = "nominal" | "watch" | "drift";

/** Pass the API's `ood_score` and the policy's `ood_threshold` as they come; nothing is adjusted client-side. */
export function oodBand(score: number, oodThreshold: number): OodBand {
  if (score >= oodThreshold) return "drift";
  if (score >= OOD_WATCH) return "watch";
  return "nominal";
}
