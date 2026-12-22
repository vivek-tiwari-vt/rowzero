import { pct } from "../format.ts";
import { inSentence } from "../orders/change.ts";

/** Title of "why": the single swap that would lower the chance most, or that none would. `reasons` come lowest first. */
export function whyFinding(chanceBad: number, reasons: readonly { name: string; chanceIfUsual: number }[]): string {
  const best = reasons[0];
  if (!best || chanceBad - best.chanceIfUsual < 0.05) return "No single usual value would lower the chance much";
  return `With the usual ${inSentence(best.name)}, the chance of trouble would be ${pct(best.chanceIfUsual)}, not ${pct(chanceBad)}`;
}
