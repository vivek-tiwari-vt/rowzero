/** Postel: accepts `$1,200`, `1200` and ` 12.5 `. Returns null for anything else, and for a negative amount. */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "").trim();
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(cleaned)) return null;
  return Number(cleaned);
}
