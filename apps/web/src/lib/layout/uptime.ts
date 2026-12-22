/** What a slot's share of passed checks amounts to. Unknown is its own state, never "down". */
export function barState(share: number | null) {
  if (share === null) return { tone: null, said: "not checked" } as const;
  if (share >= 1) return { tone: "status-safe", said: "running" } as const;
  if (share > 0) return { tone: "status-warn", said: "running some of the time" } as const;
  return { tone: "status-critical", said: "not running" } as const;
}

const minute = (at: string) => Math.floor(Date.parse(at) / 60_000);

/** One time axis for every part: the latest `most` check minutes of all rows, and each row's bar in each, or null. */
export function uptimeSlots<T extends { at: string }>(rows: readonly { bars: readonly T[] }[], most: number) {
  const first = new Map(rows.flatMap((row) => row.bars.map((bar) => [minute(bar.at), bar.at] as const)));
  const minutes = [...first.keys()].sort((a, b) => a - b).slice(-most);
  const slots = rows.map((row) => {
    const own = new Map(row.bars.map((bar) => [minute(bar.at), bar]));
    return minutes.map((at) => own.get(at) ?? null);
  });
  return { times: minutes.map((at) => first.get(at)!), slots };
}
