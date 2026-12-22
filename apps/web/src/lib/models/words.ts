/** The workshop's stored names in plain words. A name this file does not know gets a plain stand-in, never itself. */
import type { DataVersion, Model } from "../api/types.ts";
import type { ColorKey } from "../charts.ts";
import { columnName, problemOf, valueText, type IndustryWords, type Noun } from "../labels/index.ts";

export type Family = Model["family"];
export type Job = Model["job"];
export type Origin = "example" | "correction" | "known_outcome" | "made_up";
export type Check = DataVersion["findings"][number]["check"];
export type Outcome = NonNullable<Model["verdict"]>["outcome"];

/**
 * Plain name, then the name an engineer knows it by. A plain name is one thing, so that it reads before "decides"
 * and after "by".
 */
export const FAMILIES: Record<Family, [string, string]> = {
  nvidia_tabular: ["NVIDIA's table model", "NVIDIA KumoTabular"],
  stand_in: ["A simple stand-in", "stand-in, not NVIDIA's model"],
  logistic: ["A weighted score", "logistic regression"],
  random_forest: ["A vote of many trees", "random forest"],
  extra_trees: ["A vote of looser trees", "extra trees"],
  boosted_trees: ["A chain of small trees", "XGBoost boosted trees"],
  neighbours: ["A look at similar past rows", "nearest neighbours"],
  blend: ["A team of the best three", "blend"],
  ridge: ["A straight-line estimate", "ridge regression"],
  nearest_rows: ["A distance to known rows", "nearest rows"],
  local_density: ["A measure of crowding", "local density"],
  isolation_forest: ["A test of standing apart", "isolation forest"],
};

export const modelName = (family: string): string => FAMILIES[family as Family]?.[0] ?? "A new kind of model";
export const realName = (family: string): string => FAMILIES[family as Family]?.[1] ?? "not named yet";

/** A name in the middle of a sentence: "A chain" becomes "a chain", "NVIDIA" and "US" stay. */
export const within = (name: string): string => (/^.\p{Lu}/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));

/** What one answer of a job is called: a problem of the business, or a value of the column it guesses. */
export const answerName = (words: IndustryWords, job: Pick<Model, "job" | "target">, key: string): string =>
  job.job === "problem" ? problemOf(words, key).name : valueText(words, job.target, key);

export const ORIGIN_COLORS: Record<Origin, ColorKey> = { example: "series-1", correction: "series-2", known_outcome: "series-3", made_up: "series-4" };

export function originName(origin: string, noun: Noun): string {
  if (origin === "example") return "Examples";
  if (origin === "correction") return "Corrections";
  if (origin === "known_outcome") return `Past ${noun.many} with a known outcome`;
  return origin === "made_up" ? "Made up" : "From somewhere else";
}

const CHECKS: Record<Check, string> = {
  exact_copy: "Exact copies",
  near_copy: "Near copies",
  missing_answer: "Rows with no answer",
  also_in_exam: "Copies of an exam row",
  far_out_number: "A number far outside the rest",
  doubtful_answer: "An answer that looks wrong",
  rare_problem: "A rare problem",
};

export const checkName = (check: string): string => CHECKS[check as Check] ?? "Another check";
export const actionName = (action: string): string => (action === "removed" ? "Left out" : action === "flagged" ? "Kept, and marked for a person" : "Looked at");

/** The new model against the one it was tested beside, to read after "The new model is". */
export const OUTCOME_WORDS: Record<Outcome, string> = { better: "better than", same: "about the same as", worse: "worse than" };
export const outcomeName = (outcome: string): string => OUTCOME_WORDS[outcome as Outcome] ?? "not judged against";

export function jobQuestion(words: IndustryWords, job: string, target: string): string {
  if (job === "problem") return "Which problem is it?";
  if (job === "amount") return "How much is at stake?";
  if (job === "new_kind") return "Is this unlike anything seen?";
  // Column names can be questions or phrases, so they are quoted whole.
  return `Guess “${columnName(words, target)}” from the rest`;
}
