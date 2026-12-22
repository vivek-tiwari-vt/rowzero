import { formatAs } from "../format.ts";

/** Title of "why": the single swap that would lower the chance most, or that none would. `reasons` come lowest first. */
export function whyFinding(chanceBad: number, reasons: readonly { name: string; chanceIfUsual: number }[]): string {
  const best = reasons[0];
  if (!best || chanceBad - best.chanceIfUsual < 0.05) return "No single usual value would lower the chance much";
  return `If “${best.name}” were usual, the chance of trouble would be ${formatAs("chance", best.chanceIfUsual)}, not ${Math.round(chanceBad * 100)}`;
}

/** The order keeps the chance it arrived with; "why" scores it with the model as it is now. Says so when the two differ. */
export function rescored(stored: number, now: number): string | null {
  const [then, again] = [Math.round(stored * 100), Math.round(now * 100)];
  return then === again ? null : `It has learned since: scored again now, this would be ${again} in 100.`;
}
