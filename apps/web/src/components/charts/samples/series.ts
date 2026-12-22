/** Smooth, repeatable made-up numbers, the same on server and browser. */
export const wave = (count: number, base: number, swing: number, shift = 0) =>
  Array.from({ length: count }, (_, i) => Math.max(0, Math.round(base + swing * Math.sin((i + shift) / 3) + (swing / 3) * Math.sin((i + shift) * 1.7) + (i * swing) / count)));

export const days = (count: number) => Array.from({ length: count }, (_, i) => `${(i % 28) + 1} ${["Sep", "Oct", "Nov", "Dec"][Math.floor(i / 28) % 4]}`);
