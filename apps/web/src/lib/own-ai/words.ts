/** The stored names of an own AI in plain words. */
import type { CheckResult, Estimate, Example, HubModel, OwnModelOut } from "../api/types.ts";
import { integer } from "../format.ts";

export type Way = OwnModelOut["way"];

export const WAYS: Record<Way, { name: string; real: string; does: string }> = {
  simple: { name: "Word counting", real: "TF-IDF and logistic regression", does: "Learns which words go with which answer. Free, and runs here without a rented machine." },
  instructions: { name: "Written instructions", real: "Nemotron 3.5 Lightning on Nebius Token Factory", does: "Rewrites its instructions until they do well. Costs cents, and needs the Token Factory key." },
  trained: { name: "A model of your own", real: "LoRA fine-tuning on an NVIDIA GPU at Nebius", does: "Trains a model you choose on a rented graphics card. Needs a Nebius project." },
};

export const SOURCES: Record<Example["source"], string> = {
  typed: "Typed or pasted",
  orders: "Past orders",
  hugging_face: "Hugging Face",
  web: "The web",
  made_up: "Made up",
  correction: "Corrections",
};

export const FOUND: Record<Example["found"][number], string> = {
  exact_copy: "Exact copy",
  near_copy: "Near copy",
  no_answer: "No answer",
  too_long: "Too long",
  answer_not_listed: "Answer not on the list",
  two_answers: "Two answers to one question",
  second_ai_disagrees: "A second AI disagrees",
  thumbs_down: "A user's thumbs down",
};

export const PARTS = { learn: "Learn from", tune: "Try out on", exam: "Final exam" } as const;

export const COST_PARTS: Record<Estimate["lines"][number]["part"], string> = {
  write_examples: "Writing more examples",
  get_ready: "Getting the machine ready",
  training: "Training",
  exam: "The exams",
  disk: "Disk",
  second_ai: "The AI that judges",
};

export const GPUS: Record<NonNullable<HubModel["smallest_gpu"]>, string> = {
  l40s: "NVIDIA L40S",
  rtx6000: "NVIDIA RTX PRO 6000",
  h100: "NVIDIA H100",
  h200: "NVIDIA H200",
  b200: "NVIDIA B200",
};

export const CANNOT_RENT: Record<NonNullable<Estimate["cannot_rent"]>, string> = {
  not_connected: "No Nebius project is connected.",
  no_limit_set: "The owner has not set a spending limit for graphics cards.",
  sign_in: "Sign in to rent a graphics card.",
  team_not_allowed: "The owner has not allowed this team to rent graphics cards.",
  not_allowed: "Your role may not spend money.",
  over_limit: "This does not fit in what is left of the spending limit.",
  already_running: "Another training job is running.",
};

const FIT_REASONS: Record<HubModel["reasons"][number], string> = {
  gated: "its maker asks you to accept terms first",
  private: "it is private",
  needs_author_code: "it needs its author's code to run, which is never allowed",
  not_a_text_model: "it is not a plain text model",
  already_compressed: "it is already compressed",
  no_safetensors: "it is not stored in the safe file format",
  too_large: "it is too large for one graphics card",
  size_unknown: "its size is not stated",
  family_not_listed: "nobody here has tried its family yet",
};

const FIT: Record<HubModel["fit"], string> = {
  ready: "Can be trained here",
  untried: "May work, not tried yet",
  needs_account: "Needs your Hugging Face account",
  cannot: "Cannot be trained here",
};

export const LICENCE_USE: Record<HubModel["licence_use"], string> = {
  open: "Free to use, for business too",
  read_first: "Read the licence before you use it",
  not_for_business: "Not for business: it can be tried, never opened to users",
};

/** "Cannot be trained here: it is private." */
export const fitSentence = (model: Pick<HubModel, "fit" | "reasons">): string =>
  `${FIT[model.fit]}${model.reasons.length ? `: ${model.reasons.map((reason) => FIT_REASONS[reason]).join(", and ")}` : ""}.`;

export const sizeWords = (weights: number | null): string =>
  weights === null ? "size not stated" : weights >= 1e9 ? `${Number((weights / 1e9).toFixed(1))} billion` : `${integer(Math.round(weights / 1e6))} million`;

/** A size a stranger can compare, above the model's own name. */
export const sizeClass = (weights: number | null): string =>
  weights === null ? "Size not stated" : `${weights < 1e9 ? "Small" : weights < 5e9 ? "Middle-sized" : "Large"}, ${sizeWords(weights)}`;

export const makerOf = (name: string): string => name.split("/")[0];

export const CHECKS: Record<CheckResult["check"], string> = {
  same_exam: "The exam is the one set before training",
  not_seen: "No exam question was learned from",
  all_answered: "Every exam question has one answer",
  score_matches: "The score agrees with the stored answers",
  second_ai: "The AI that judges passed its own test",
  enough_rows: "The exam is large enough",
  beats_start: "It is better than before training",
};

const ROUGH_ROWS = 100;

/** What one check of the referee compared, in one sentence (services/own_ai/referee.py `judge`). `rows` is the exam's size. */
export function checkSentence({ check, outcome, expected, found }: CheckResult, rows: number): string {
  const passed = outcome === "passed";
  const figure = (value: CheckResult["found"]) => (typeof value === "number" ? String(Math.round(value * 100) / 100) : String(value));
  switch (check) {
    case "same_exam":
      return passed ? "The seal is the same as before training." : "The seal differs from the one set before training.";
    case "not_seen":
      return `${figure(found)} of ${rows} exam questions were among the examples.`;
    case "all_answered":
      return `${figure(found)} of ${figure(expected)} exam questions have one answer.`;
    case "score_matches":
      return `Recomputed from the stored answers: ${figure(expected)}. Reported: ${figure(found)}.`;
    case "second_ai":
      return `The AI that judges: ${figure(found)}.`;
    case "enough_rows":
      // The bar is lower for the rarest answer of a large sorting exam.
      return `${expected === ROUGH_ROWS ? `${figure(found)} exam questions` : `The rarest answer has ${figure(found)} exam questions`}; ${figure(expected)} are needed for a firm score.`;
    case "beats_start":
      if (found === null) return "There is no score from before training to compare with.";
      return found === "better" ? "It is better than before training." : found === "worse" ? "It is worse than before training." : "It is too close to tell from before training.";
  }
}

export const CHECK_OUTCOMES = { passed: ["Passed", "safe"], caution: ["Take care", "warn"], blocked: ["Blocked", "critical"] } as const;

export const OUTCOMES = { better: "better", same: "too close to tell", worse: "worse", nothing_live: "nothing to compare with", no_exam: "no exam" } as const;
