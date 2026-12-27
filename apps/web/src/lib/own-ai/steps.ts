/** What each step of `train_own_ai` found (services/workflows/train_own_ai.py), for the run view. */
import { formatAs, integer } from "../format.ts";
import type { Question, Reading } from "../workflows/facts.ts";
import type { StepName } from "../workflows/run.ts";
import type { WorkflowRun } from "../api/types.ts";
import { money, spentMoney } from "./cost.ts";
import { hourPrice } from "./state.ts";
import { CHECK_OUTCOMES, CHECKS, COST_PARTS, FOUND, OUTCOMES, SOURCES, WAYS, type Way } from "./words.ts";

type Facts = Record<string, unknown>;

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const entries = (value: unknown): [string, unknown][] => (typeof value === "object" && value !== null ? Object.entries(value) : []);
const items = (value: unknown): Facts[] => (Array.isArray(value) ? value.filter((v): v is Facts => typeof v === "object" && v !== null) : []);
const count = (n: number, one: string, many = `${one}s`) => `${integer(n)} ${n === 1 ? one : many}`;
const known = <T extends object>(words: T, key: string): key is string & keyof T => Object.hasOwn(words, key);
const way = (key: unknown): string => (known(WAYS, String(key)) ? WAYS[String(key) as Way].name : "Another way");
const leftOut = (f: Facts) => entries(f.left_out).map(([key, reason]) => `${way(key)} was left out: ${String(reason)}`);

export const OWN_READERS: Partial<Record<StepName, (facts: Facts) => Reading>> = {
  gather_examples: (f) => {
    const parts = entries(f.by_source).flatMap(([key, value]) => (num(value) && known(SOURCES, key) ? [{ label: SOURCES[key], value: num(value)! }] : []));
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    return total ? { lines: [`Found ${count(total, "example")}.`], chart: { type: "split", finding: `${count(total, "example")}, by where they came from`, parts } } : { lines: [] };
  },
  check_examples: (f) => {
    const kept = num(f.kept);
    if (kept === null) return { lines: [] };
    const found = entries(f.by_check).flatMap(([key, value]) => (num(value) && known(FOUND, key) ? [`${FOUND[key]}: ${integer(num(value)!)}.`] : []));
    return { lines: [`Kept ${count(kept, "example")}, removed ${integer(num(f.removed) ?? 0)} and marked ${integer(num(f.flagged) ?? 0)} to look at.`, ...found] };
  },
  set_exam_aside: (f) => {
    const [learn, tune, exam] = [num(f.learn), num(f.tune), num(f.exam)];
    if (learn === null || exam === null) return { lines: [] };
    return { lines: [`${count(learn, "example")} to learn from, ${integer(tune ?? 0)} to try out on, ${integer(exam)} sealed for the final exam.`] };
  },
  write_examples: (f) => {
    const written = num(f.written);
    if (written === null) return { lines: [] };
    const dropped = num(f.dropped);
    // Older runs marked disagreements without removing them.
    const rejected = num(entries(f.by_reason).find(([reason]) => reason === "second_ai_disagrees")?.[1]);
    return {
      lines: [
        `Wrote ${count(written, "example")}${dropped === null ? "" : ` and dropped ${integer(dropped)} in the first checks`}.`,
        ...(rejected ? [`A second AI gave a different answer for ${integer(rejected)} of the dropped examples.`] : []),
        ...(f.used === true ? ["Word counting used the examples that passed the checks."] : f.used === false ? ["Word counting left all the extra examples out."] : []),
      ],
    };
  },
  score_before: (f) => (num(f.instructions) === null ? { lines: [] } : { lines: [`With plain instructions it scored ${Math.round(num(f.instructions)!)} out of 100.`] }),
  agree_cost: (f) => {
    const approved = num(f.approved_usd);
    const lines = items(f.lines).flatMap((l) => (known(COST_PARTS, String(l.part)) && num(l.high_usd) !== null ? [`${COST_PARTS[l.part as keyof typeof COST_PARTS]}: up to ${money(num(l.high_usd)!)}.`] : []));
    return { lines: [...(approved === null ? [] : [`You agreed to at most ${money(approved)}.`]), ...lines] };
  },
  train_on_gpu: (f) => {
    const [step, steps, minutes, spent] = [num(f.step), num(f.steps), num(f.minutes), num(f.spent_usd)];
    return {
      lines: [
        ...(steps ? [`${integer(step ?? 0)} of ${integer(steps)} steps done.`] : []),
        ...(minutes === null ? [] : [`${formatAs("decimal", minutes)} min on the machine${spent === null ? "" : `, ${spentMoney(spent)} so far`}.`]),
      ],
    };
  },
  pick_best: (f) => {
    const picked = text(f.picked);
    const scores = entries(f.tune).flatMap(([key, value]) => (num(value) === null ? [] : [`${way(key)}: ${Math.round(num(value)!)} out of 100 on the examples to try out on.`]));
    return { lines: [...(picked ? [`${way(picked)} did best.`] : []), ...scores, ...leftOut(f)] };
  },
  sit_exam: (f) => {
    const scores = items(f.scores).filter((s) => num(s.after) !== null);
    const rows = scores.map((s) => ({ id: String(s.way), label: way(s.way), value: num(s.after)!, low: num(s.low) ?? num(s.after)!, high: num(s.high) ?? num(s.after)! }));
    return {
      lines: [
        ...scores.map((s) => `${way(s.way)} scored ${Math.round(num(s.after)!)} out of 100${num(s.before) === null ? "" : `, before ${Math.round(num(s.before)!)} (${known(OUTCOMES, String(s.outcome)) ? OUTCOMES[s.outcome as keyof typeof OUTCOMES] : "not judged"})`}.`),
        ...leftOut(f),
      ],
      chart: rows.length ? { type: "ladder", finding: "The final exam, with the range each score could have", rows } : undefined,
    };
  },
  referee: (f) => {
    const checks = items(f.checks);
    const outcome = String(f.outcome);
    return {
      lines: [
        ...(known(CHECK_OUTCOMES, outcome) ? [`The referee says: ${CHECK_OUTCOMES[outcome as keyof typeof CHECK_OUTCOMES][0].toLowerCase()}.`] : []),
        ...checks.flatMap((c) => (c.outcome !== "passed" && known(CHECKS, String(c.check)) ? [`Not met: ${CHECKS[c.check as keyof typeof CHECKS].toLowerCase()}.`] : [])),
      ],
    };
  },
  open_to_users: (f) => {
    if (!text(f.address)) return { lines: [] };
    const replayed = num(f.replayed);
    return { lines: [`Its page is ${String(f.address)}.`, ...(replayed ? [`Before opening, it answered ${integer(num(f.agreed) ?? 0)} of ${integer(replayed)} exam questions as in training.`] : [])] };
  },
};

/** The two folded answers while a run is open: only what its own steps say, never the form's default. */
export function chosenLines(run: Pick<WorkflowRun, "steps">): { model: string; cost: string } {
  const facts = (name: StepName) => (run.steps.find((step) => step.name === name)?.facts ?? {}) as Facts;
  const agreed = facts("agree_cost");
  const [base, approved, limit] = [text(agreed.base), num(agreed.approved_usd), num(agreed.limit_usd)];
  const spent = num(facts("train_on_gpu").spent_usd);
  const unknown = "Chosen when this training started.";
  const cost =
    approved === null
      ? unknown
      : spent !== null
        ? `It has cost ${spentMoney(spent)} of the ${money(approved)} you agreed to.`
        : limit !== null && limit > approved
          ? `It could now cost up to ${money(limit)}; you agreed to ${money(approved)}.`
          : `You agreed to at most ${money(approved)}.`;
  return { model: base ? `With a model of your own, from ${base}.` : unknown, cost };
}

/** What a training run that waits is asking, from the facts of the asking step. */
export function ownQuestion(name: StepName, asked: Facts, run: Pick<WorkflowRun, "steps">): Question | null {
  const reason = text(asked.reason);
  if (name === "agree_cost") {
    const limit = num(asked.limit_usd);
    const approved = num(asked.approved_usd);
    if (limit === null) return null;
    return {
      title: `The cost went up. Train it, up to ${money(limit)}?`,
      lines: approved === null ? [] : [`You agreed to ${money(approved)}. With the final examples it could now cost up to ${money(limit)}.`],
      yes: `Train, up to ${money(limit)}`,
      limit,
    };
  }
  if (name === "sit_exam") return { title: "Run the exam again?", lines: [reason ?? "An answer did not come."], yes: "Run the exam again" };
  if (name === "open_to_users") {
    // Opening a trained model rents its machine, so the button says so.
    const isTrained = run.steps.some((step) => step.name === "train_on_gpu" && step.facts?.model_id === asked.model_id && asked.model_id !== undefined);
    const hourly = hourPrice(run, asked.model_id);
    const paid = hourly === null ? "paid by the hour" : `about ${money(hourly)} an hour`;
    const cost = isTrained ? [`Opening starts its machine, ${paid}.`] : [];
    const price = isTrained ? `, ${paid}` : "";
    return reason
      ? { title: "Try opening it again?", lines: [reason, ...cost], yes: `Try again${price}` }
      : { title: "Open it to users?", lines: ["Anyone with its address will be able to ask it. The referee has passed it.", ...cost], yes: `Open it${price}` };
  }
  return { title: "Go on?", lines: reason ? [reason] : [], yes: "Go on" };
}
