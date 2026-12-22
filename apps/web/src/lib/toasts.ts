/** How toasts behave (docs/03 11.5). */

/** Longer words stay longer: 4 s and 40 ms a letter, 10 s at most. */
export const toastMs = (words: string): number => Math.min(10_000, 4_000 + 40 * words.length);

export interface Stacked<T> {
  toast: T;
  /** How often the same words arrived. */
  times: number;
  ids: Array<string | number>;
}

/** The same words again count up in the place of the first one seen, which is the newest. */
export function stackToasts<T extends { id: string | number; title: string; detail: string; tone: string }>(toasts: readonly T[]): Array<Stacked<T> & { key: string }> {
  const stacked = new Map<string, Stacked<T> & { key: string }>();
  for (const toast of toasts) {
    const key = JSON.stringify([toast.tone, toast.title, toast.detail]);
    const same = stacked.get(key);
    if (same) {
      same.times += 1;
      same.ids.push(toast.id);
    } else stacked.set(key, { key, toast, times: 1, ids: [toast.id] });
  }
  return [...stacked.values()];
}
