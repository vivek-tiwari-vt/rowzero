/** The titles of this feature's charts, computed from what is drawn (docs/03 5.1). */
import { integer } from "../format.ts";
import { money } from "./cost.ts";
import { OUTCOMES } from "./words.ts";

const count = (n: number, one: string, many = `${one}s`) => `${integer(n)} ${n === 1 ? one : many}`;

export function splitFinding(parts: { learn?: number; tune?: number; exam?: number }): string {
  const exam = parts.exam ?? 0;
  return `It learns from ${count(parts.learn ?? 0, "example")} and is examined on ${count(exam, "other")}`;
}

export function sourceFinding(total: number, sources: number): string {
  return `${count(total, "example")} from ${count(sources, "source")}`;
}

export function problemsFinding(rows: readonly { label: string; value: number }[]): string {
  const top = rows.reduce<{ label: string; value: number } | null>((best, row) => (!best || row.value > best.value ? row : best), null);
  return top ? `The clean-up found "${top.label.toLowerCase()}" most often, ${count(top.value, "time")}` : "The clean-up found nothing wrong";
}

export function costFinding(rows: readonly { label: string; high: number }[]): string {
  const top = rows.reduce<{ label: string; high: number } | null>((best, row) => (!best || row.high > best.high ? row : best), null);
  return top && top.high > 0 ? `${top.label} is the largest part, up to ${money(top.high)}` : "Nothing costs money";
}

/** A writing job's score is itself the comparison with the untrained model, so there is no "before" figure. */
export function examFinding(kind: "sort" | "write", before: number | null, after: number, outcome: "better" | "same" | "worse" | "nothing_live" | "no_exam"): string {
  if (kind === "write") {
    const than = outcome === "better" ? ", better than before training" : outcome === "worse" ? ", worse than before training" : outcome === "same" ? ", too close to tell from before training" : "";
    return `Its answer was preferred in ${Math.round(after)} of 100${than}`;
  }
  const scored = `It scored ${Math.round(after)} out of 100`;
  if (before === null) return `${scored}, with no score from before training`;
  const change = Math.round(after) - Math.round(before);
  return `${scored}, ${change === 0 ? "the same as" : `${Math.abs(change)} ${change > 0 ? "above" : "below"}`} before (${OUTCOMES[outcome]})`;
}

export function lossFinding(loss: readonly (readonly [number, number, number | null])[]): string {
  const from = loss[0][1].toFixed(2);
  const [steps, last] = loss.at(-1)!;
  const to = last.toFixed(2);
  const moved = from === to ? `stayed at ${to}` : `${Number(to) < Number(from) ? "fell" : "rose"} from ${from} to ${to}`;
  return `The error ${moved} over ${integer(steps)} steps`;
}

export function scoresFinding(rows: readonly { label: string; value: number }[]): string {
  const top = rows.reduce<{ label: string; value: number } | null>((best, row) => (!best || row.value > best.value ? row : best), null);
  return top ? `"${top.label}" scored highest, ${Math.round(top.value)} out of 100` : "No AI has sat an exam yet";
}

export function byAnswerFinding(rows: readonly { label: string; value: number }[]): string {
  const low = rows.reduce<{ label: string; value: number } | null>((worst, row) => (!worst || row.value < worst.value ? row : worst), null);
  return low ? `It does worst on "${low.label}", ${Math.round(low.value)} out of 100` : "No answer has a score of its own";
}
