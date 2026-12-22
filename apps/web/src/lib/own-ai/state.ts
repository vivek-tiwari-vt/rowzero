/** Where one own AI stands: a sentence, the next step, and the one thing to press, if there is one. */
import type { OwnAiOut, OwnModelOut, WorkflowRun } from "../api/types.ts";
import { blockedBy } from "./licence.ts";
import type { ChipTone } from "./tone.ts";

/** The fewest examples anything learns from (docs/09 9.3). */
export const FEWEST = 10;

export type Main = "copy" | "add" | "train" | "answer" | "open" | "wake";
export type StateKey = "ready_open" | "ready_closed" | "training" | "asking" | "asleep" | "waking" | "open" | "tested" | "forbidden" | "blocked" | "failed" | "enough" | "few";

export interface State {
  key: StateKey;
  label: string;
  tone: ChipTone;
  sentence: string;
  next: string;
  main: Main | null;
}

type Own = Pick<OwnAiOut, "is_ready_made" | "kind" | "examples" | "models" | "live_id" | "awake" | "credits">;
type Run = Pick<WorkflowRun, "steps">;

const STATES: Record<StateKey, Omit<State, "key">> = {
  ready_open: { label: "Open to users", tone: "safe", sentence: "Anyone with its address can ask it. It is finished, and nobody can change it.", next: "Make a copy to work on.", main: "copy" },
  ready_closed: { label: "Not open", tone: "muted", sentence: "It is not open: it has no tested model. Its examples can be copied.", next: "Make a copy to work on.", main: "copy" },
  training: { label: "Training", tone: "accent", sentence: "It is being trained now.", next: "Follow the steps below, or stop it.", main: null },
  asking: { label: "Waits for you", tone: "warn", sentence: "The training waits for your answer.", next: "Answer it under Training.", main: "answer" },
  asleep: { label: "Asleep", tone: "muted", sentence: "It is open to users, but its machine is asleep and costs nothing.", next: "Wake it when someone needs it.", main: "wake" },
  waking: { label: "Waking", tone: "accent", sentence: "Its machine is starting. This takes a few minutes and is paid for.", next: "Wait until it says open.", main: null },
  open: { label: "Open to users", tone: "safe", sentence: "Anyone with its address can ask it.", next: "Send people to its page.", main: null },
  tested: { label: "Tested, not open", tone: "accent", sentence: "It passed the referee, and no user can reach it yet.", next: "Open it to users.", main: "open" },
  forbidden: { label: "Tested, cannot open", tone: "critical", sentence: "It passed the referee, but the licence of its data forbids opening it.", next: "Remove those examples, then train again.", main: "train" },
  blocked: { label: "Blocked", tone: "critical", sentence: "The referee blocked its score, so it cannot be opened.", next: "Look at the checks, then train again.", main: "train" },
  failed: { label: "Did not finish", tone: "critical", sentence: "The last training ended without a model.", next: "Read why, then train again.", main: "train" },
  enough: { label: "Not trained", tone: "muted", sentence: "It has examples and has not been trained.", next: "Look at the cost, then train it.", main: "train" },
  few: { label: "Needs examples", tone: "muted", sentence: `It needs at least ${FEWEST} examples with an answer.`, next: "Add examples.", main: "add" },
};

export const isOpenable = (model: Pick<OwnModelOut, "status" | "referee">) => (model.status === "tested" || model.status === "past") && model.referee !== null && model.referee.outcome !== "blocked";

function keyOf(own: Own, run: Pick<WorkflowRun, "status"> | null): StateKey {
  if (own.is_ready_made) return own.live_id ? "ready_open" : "ready_closed";
  if (run?.status === "needs_you") return "asking";
  if (run?.status === "running") return "training";
  if (own.live_id) return own.awake === "asleep" ? "asleep" : own.awake === "waking" ? "waking" : "open";
  if (own.models.some(isOpenable)) return blockedBy(own.credits) ? "forbidden" : "tested";
  if (own.models.some((m) => m.status === "blocked")) return "blocked";
  if (own.models.some((m) => m.status === "failed")) return "failed";
  return own.examples >= FEWEST ? "enough" : "few";
}

/** `hasKey` null while it is not known: a missing Token Factory key is named only when it really is missing. */
export function stateOf(own: Own, run: Pick<WorkflowRun, "status"> | null, hasKey: boolean | null = null): State {
  const key = keyOf(own, run);
  const state = { key, ...STATES[key] };
  if (key === "ready_closed" && own.kind === "write" && hasKey === false) {
    state.sentence = "It is not open: it needs a Token Factory key, which is not connected. Its examples can be copied.";
  }
  const live = own.models.findIndex((m) => m.id === own.live_id);
  if (live >= 0 && !own.is_ready_made && own.models.slice(live + 1).some((m) => m.status === "tested" && isOpenable(m))) {
    state.sentence += " A newer tested version is not open yet.";
  }
  return state;
}

const factsOf = (run: Run | null, name: string) => (run?.steps.find((step) => step.name === name)?.facts ?? {}) as Record<string, unknown>;

/** The model whose exam is the AI's result and which is offered to users: the open one, else the one its newest run
 * picked, else the newest that may be opened, else the newest that sat the exam. */
export function shownModel(own: Pick<OwnAiOut, "models" | "live_id">, run: Run | null): OwnModelOut | null {
  const openable = own.models.filter(isOpenable);
  const offered = factsOf(run, "open_to_users").model_id;
  const picked = factsOf(run, "pick_best").picked;
  return (
    own.models.find((m) => m.id === own.live_id) ??
    openable.find((m) => m.id === offered) ??
    openable.findLast((m) => m.way === picked) ??
    openable.at(-1) ??
    own.models.findLast((m) => m.exam !== null) ??
    null
  );
}

/** What keeping a trained model open costs an hour, on the card it was trained on. Null when the newest run did not
 * train this model: then no figure is shown rather than a guessed one. */
export function hourPrice(run: Run | null, modelId: unknown): number | null {
  const price = factsOf(run, "agree_cost").open_per_hour_usd;
  return factsOf(run, "train_on_gpu").model_id === modelId && typeof price === "number" && price > 0 ? price : null;
}
