import type { AutomationCreate, AutomationPreview } from "../api/types.ts";
import { integer } from "../format.ts";
import type { Noun } from "../labels/index.ts";

const DOES: Record<AutomationCreate["outcome"], string> = { start_fix: "would start by themselves", ask_person: "would ask a person", note_only: "would only be noted" };

/** How many orders end up differently: half the sum of what each outcome gained or lost. */
export const changedBy = ({ before, after }: Pick<AutomationPreview, "before" | "after">): number =>
  (["start_fix", "ask_person", "note_only"] as const).reduce((sum, key) => sum + Math.abs((after[key] ?? 0) - (before[key] ?? 0)), 0) / 2;

export function effectWords(preview: AutomationPreview, outcome: AutomationCreate["outcome"], noun: Noun): string {
  const gained = (preview.after[outcome] ?? 0) - (preview.before[outcome] ?? 0);
  if (!preview.orders) return `No ${noun.one} has needed a fix yet, so there is nothing to try it on.`;
  if (gained === 1) return `1 more ${noun.one} like this ${outcome === "start_fix" ? "would start by itself" : DOES[outcome]}.`;
  if (gained > 0) return `${integer(gained)} more ${noun.many} like these ${DOES[outcome]}.`;
  if (!preview.matched) return `No past ${noun.one} fits this rule.`;
  return `${integer(preview.matched)} past ${preview.matched === 1 ? `${noun.one} fits` : `${noun.many} fit`}; none would end up differently.`;
}
