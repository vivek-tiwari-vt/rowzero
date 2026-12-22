export interface Spend {
  used: number;
  limit: number;
  expected?: { low: number; high: number };
}

/** Where everything lies between nothing (0) and the limit (1); null without a limit to measure against. */
export function spendBar({ used, limit, expected }: Spend) {
  if (!(limit > 0)) return null;
  const share = (usd: number) => Math.min(1, Math.max(0, usd / limit));
  return {
    used: share(used),
    expected: expected ? { from: share(expected.low), to: share(Math.max(expected.low, expected.high)) } : null,
    isReached: used >= limit,
  };
}

/** Whole cents, rounded down, so money that is still under the limit is never written as the limit. */
export const centsDown = (usd: number) => Math.floor(usd * 100 + 1e-6) / 100;
