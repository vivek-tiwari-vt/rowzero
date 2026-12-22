export const UNUSUAL_WORDS = ["Very usual", "Usual", "A bit unusual", "Unusual", "Very unusual"] as const;
export type UnusualLevel = 1 | 2 | 3 | 4 | 5;

/** Five steps of how unusual an order looks. At the policy's threshold or above it is the last one. */
export function unusualLevel(score: number, threshold: number): UnusualLevel {
  if (!Number.isFinite(score) || score <= 0 || !(threshold > 0)) return 1;
  if (score >= threshold) return 5;
  return (1 + Math.floor((score / threshold) * 4)) as UnusualLevel;
}
