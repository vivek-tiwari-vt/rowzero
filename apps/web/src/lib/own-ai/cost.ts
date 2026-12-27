/** The cost step in words. Money is always shown with cents. */
import type { Estimate, GpuChoice, OwnModelOut, TrainChoices, Spending } from "../api/types.ts";
import { usd } from "../format.ts";
import { centsDown } from "../layout/spend.ts";

export const money = (value: number): string => usd(value, 2);

/** Money already used, rounded down like the bar beside it, so "used" never reads as the limit before it is. */
export const spentMoney = (value: number): string => money(centsDown(value));

/** Only word counting can use extra examples. Turning it off also cancels the paid request. */
export function withWays(choices: TrainChoices, ways: TrainChoices["ways"]): TrainChoices {
  const keepWritten = choices.ways.includes("simple") && ways.includes("simple");
  return { ...choices, ways, gpu: null, written_examples: keepWritten ? choices.written_examples : 0 };
}

/** "Estimated $0.40 to $1.25, it cost $0.61", once both are known. */
export function estimatedAndSpent(model: Pick<OwnModelOut, "estimated_low_usd" | "estimated_high_usd" | "spent_usd">): string | null {
  const { estimated_low_usd: low, estimated_high_usd: high, spent_usd: spent } = model;
  return low === null || high === null || spent === null ? null : `Estimated ${money(low)} to ${money(high)}, it cost ${money(spent)}`;
}

/** `trains` is whether a model of your own is one of the chosen ways. */
export function costSentence(estimate: Estimate | null, trains: boolean): string {
  if (!estimate) return "The cost is not known yet";
  if (trains && !estimate.chosen) return "No graphics card here holds this model, so the cost of training it is not known";
  const { low_usd: low, high_usd: high, limit_usd: limit } = estimate;
  if (high === 0 && limit === 0) return "It costs $0.00: it runs here, with no rented machine";
  const range = low === high ? `About ${money(high)}` : `Between ${money(low)} and ${money(high)}`;
  return `${range}, and never more than ${money(limit)} by your approval`;
}

export interface TrainButton {
  label: string;
  /** The ways to choose first, instead of starting: a press that shows no amount never starts anything. */
  switchTo?: string[];
  /** Why it cannot be pressed; null when it can. */
  why: string | null;
}

/** The button carries the amount. When the machine cannot be rented, the other chosen ways still run. */
export function trainButton(estimate: Estimate | null, ways: readonly string[], cannot: string | null): TrainButton {
  if (!estimate) return { label: "Train it", why: "Waiting for the cost." };
  const label = estimate.limit_usd === 0 ? "Train it, for $0.00" : `Train it, up to ${money(estimate.limit_usd)}`;
  if (!ways.includes("trained") || estimate.can_rent) return { label, why: null };
  const why = cannot ?? "This model fits no graphics card here.";
  if (ways.length === 1) return { label, why };
  return { label: "Leave out the model of your own", why: null, switchTo: ways.filter((way) => way !== "trained") };
}

/** How another graphics card compares with the chosen one. */
export function compareGpu(other: GpuChoice, chosen: GpuChoice): string {
  const dearer = other.high_usd - chosen.high_usd;
  const slower = Math.round(other.high_minutes - chosen.high_minutes);
  const price = Math.abs(dearer) < 0.005 ? "Same cost" : `${money(Math.abs(dearer))} ${dearer > 0 ? "more" : "less"}`;
  return `${price}, ${slower === 0 ? "about as fast" : `about ${Math.abs(slower)} min ${slower > 0 ? "slower" : "faster"}`}`;
}

/** Said beside every cost until a job has run at Nebius. */
export const costCaveat = (hasRun: boolean | null, estimate: Pick<Estimate, "high_usd" | "speed_basis"> | null): string | null => {
  if (!estimate || estimate.high_usd === 0) return null;
  if (hasRun !== true) return "Worked out from the price list, not yet run on Nebius.";
  return estimate.speed_basis === "worked_out" ? "Worked out, not yet measured on this graphics card." : null;
};

/** The price on one of the three ways' cards. `estimate` is for that way alone. */
export function wayPrice(way: OwnModelOut["way"], estimate: Pick<Estimate, "low_usd" | "high_usd" | "chosen"> | null, base: string | null | undefined, failed = false): string {
  if (way === "simple") return "Free";
  if (way === "trained" && !base) return "Price shown when you choose a model";
  if (!estimate) return failed ? "The price could not be read" : "Working out the price…";
  const { low_usd: low, high_usd: high } = estimate;
  if (way === "trained" && !estimate.chosen) return "No card here holds this model";
  if (high === 0) return "Free";
  if (way === "instructions" && high < 0.1) return "A few cents";
  return low === high ? `About ${money(high)}` : `${money(low)} to ${money(high)}`;
}

export interface Daily {
  name: string;
  used: number;
  limit: number;
}

/** Less than half a cent left buys nothing more. */
export const isUsedUp = ({ used, limit }: Daily): boolean => limit > 0 && limit - used < 0.005;

/** The language models' three daily limits. Which calls count where is in apps/api/app/services/nebius_llm.py `load` and own_ai/instructions.py. */
export const dailyLimits = (spending: Spending): (Daily & { label: string; aside?: string })[] => [
  { name: "Your own AIs", label: "Your own AIs", used: spending.tokens_today_usd, limit: spending.tokens_per_day_usd },
  { name: "Other work", label: "Explanations, screens and other work", used: spending.llm_today_usd ?? 0, limit: spending.llm_per_day_usd ?? 0 },
  { name: "Comparisons", label: "Comparisons", aside: "also counted above", used: spending.arena_today_usd ?? 0, limit: spending.arena_per_day_usd ?? 0 },
];

export function dailyFinding(all: readonly Daily[]): string {
  const out = all.filter(isUsedUp).map((one) => one.name);
  if (!out.length) return "No daily limit is used up today";
  const last = out.pop()!;
  return `Today's limit is used up: ${out.length ? `${out.join(", ")} and ${last}` : last}`;
}
