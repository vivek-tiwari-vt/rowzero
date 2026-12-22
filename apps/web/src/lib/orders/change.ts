const listed = (parts: readonly string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/** First letter small, for a name read inside a sentence; all-capital starts such as "GPU" are kept. */
export const inSentence = (text: string): string => (/^[A-Z](?![A-Z])/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

export interface Looks {
  problem: string;
  safe: boolean;
  /** The chance of that answer, as a fraction. */
  share: number;
}

/** The one line under "Change a value". `changed` reads "distance from home at 420 km". */
export function changeSentence(changed: readonly string[], before: Looks, after: Looks): string {
  if (changed.length === 0) return "";
  const lead = `With ${listed(changed)}, this would`;
  const now = Math.round(after.share * 100);
  const was = Math.round(before.share * 100);
  if (after.safe) return before.safe ? `${lead} still look fine.` : `${lead} look fine.`;
  if (after.problem !== before.problem) return `${lead} look like “${after.problem}” instead, ${now} in 100.`;
  return now === was ? `${lead} still look like “${after.problem}”, ${now} in 100 as before.` : `${lead} still look like “${after.problem}”, ${now} in 100 instead of ${was}.`;
}

export interface SliderRange {
  min: number;
  max: number;
  step: number;
}

/** Room for every value seen, the present one and half as much again as the usual high. */
export function sliderRange(current: number, seen: readonly number[], usualHigh: number | null): SliderRange {
  const all = [current, ...seen, ...(usualHigh === null ? [] : [usualHigh * 1.5])].filter(Number.isFinite);
  const min = Math.min(0, ...all);
  const top = Math.max(...all, min);
  const whole = [current, ...seen].every(Number.isInteger);
  const max = top > min ? (whole ? Math.ceil(top) : top) : min + 1;
  // A whole-number step would not reach a value from a max of 20,000 by dragging anyway; the field stays exact.
  return { min, max, step: whole ? 1 : (max - min) / 200 };
}

/** "What may be wrong and why", in two sentences; one while `standing` is null, as nothing was compared yet. */
export function whatSeemsWrong(problem: string, certainty: "may be" | "probably" | "very likely", standing: readonly string[] | null): string[] {
  const verb = certainty === "may be" ? "may be" : `is ${certainty}`;
  const what = `The problem ${verb} “${problem}”.`;
  if (standing === null) return [what];
  return [what, standing.length === 0 ? "No single value is far outside what is usual." : `What stands out: ${listed(standing)}.`];
}

const cents = (value: number) => Math.round(value * 100) / 100;

/** A fix's cost in whole cents: what is paid and what the trouble costs add up to the total. */
export function costParts({ direct_cost_usd, total_cost_usd }: { direct_cost_usd: number; total_cost_usd: number }) {
  const total = cents(total_cost_usd);
  const direct = cents(direct_cost_usd);
  return { direct, trouble: cents(total - direct), total };
}

/** Where a fix's worth comes from; the steps add up to the worth. */
export function worthSteps(fix: { delta_ev_usd: number; total_cost_usd: number; direct_cost_usd: number }) {
  const { direct, trouble, total } = costParts(fix);
  const worth = cents(fix.delta_ev_usd);
  return [
    { id: "kept", label: "Money kept safe", value: cents(worth + total), kind: "add" as const },
    { id: "direct", label: "Cost of the fix", value: direct, kind: "take" as const },
    { id: "friction", label: "Cost of the trouble it causes", value: trouble, kind: "take" as const },
    { id: "worth", label: "Worth", value: worth, kind: "total" as const },
  ];
}

/** The answers whose bars are drawn: the one after a change always, then those that matter before or after. In the order they had. */
export function shownAnswers(classes: readonly string[], before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>, answer: string | null, most = 4): string[] {
  const weight = (name: string) => (name === answer ? Infinity : Math.max(before[name] ?? 0, after[name] ?? 0));
  const kept = [...classes].sort((a, b) => weight(b) - weight(a)).slice(0, most);
  return kept.sort((a, b) => (before[b] ?? 0) - (before[a] ?? 0));
}
