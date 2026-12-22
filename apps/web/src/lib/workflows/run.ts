/** Words and shape of a workflow run, for all four kinds. */
import type { Permission, Workflow, WorkflowRun, WorkflowSettings, WorkflowStep } from "../api/types.ts";
import type { GraphEdge, GraphNode } from "../charts.ts";
import { PART_NAMES } from "../activity.ts";
import { formatAs, utcMs } from "../format.ts";
import type { Noun } from "../labels/index.ts";
import { stepTime } from "../layout/timeline.ts";

export type Kind = WorkflowRun["kind"];
export type StepName = WorkflowStep["name"];

export const KIND_WORDS: Record<Kind, { name: string; does: string; permission: Permission }> = {
  improve_models: { name: "Make the models better", does: "Learns from what is new, examines the result and offers to put a better model to work.", permission: "train_models" },
  clear_queue: { name: "Work through the waiting list", does: "Picks the waiting fixes worth the most within a budget and starts them.", permission: "approve" },
  health_round: { name: "Check that everything works", does: "Checks every part, scores the model at work and practises losing a machine.", permission: "train_models" },
  train_own_ai: { name: "Train your own AI", does: "Builds an AI of your own for one job.", permission: "train_models" },
};

export const STEP_NAMES: Record<StepName, string> = {
  collect_rows: "Collect rows",
  clean_rows: "Clean them",
  make_rows: "Make up more rows",
  train_models: "Learn",
  compare_models: "Compare",
  final_exam: "Final exam",
  trial_run: "Try on past orders",
  go_live: "Put to work",
  find_waiting: "Find what waits",
  plan_fixes: "Plan the spending",
  start_fixes: "Start the fixes",
  check_parts: "Check the parts",
  check_score: "Check the score",
  test_recovery: "Practise a recovery",
  gather_examples: "Gather examples",
  check_examples: "Check the examples",
  set_exam_aside: "Set the exam aside",
  write_examples: "Write more examples",
  score_before: "Score before training",
  agree_cost: "Agree the cost",
  train_on_gpu: "Train",
  pick_best: "Pick the best",
  sit_exam: "Final exam",
  referee: "Referee",
  open_to_users: "Open to users",
  report: "Report",
};

export const stepName = (name: StepName, noun: Noun): string => (name === "trial_run" ? `Try on past ${noun.many}` : (STEP_NAMES[name] ?? name));

export const TRIGGER_WORDS: Record<WorkflowRun["trigger"], string> = {
  button: "by button",
  corrections: "after corrections",
  orders: "after new orders",
  schedule: "on its schedule",
  workflow: "after another check",
};

export const isOpen = (run: Pick<WorkflowRun, "status">) => run.status === "running" || run.status === "needs_you";

export function starter({ started_by: by, trigger }: Pick<WorkflowRun, "started_by" | "trigger">, noun: Noun): string {
  if (trigger !== "button") return `Started ${trigger === "orders" ? `after new ${noun.many}` : TRIGGER_WORDS[trigger]}`;
  return `Started by ${by.is_you ? "you" : (by.name ?? (by.kind === "guest" ? "a visitor" : by.kind === "member" ? "a member" : "RowZero"))}`;
}

/** The step to show when none is picked: the one at work, asking or failed, else the last that finished. */
export function stepAt(run: Pick<WorkflowRun, "steps">, picked: string | null): WorkflowStep | undefined {
  return (
    run.steps.find((s) => s.name === picked) ??
    run.steps.find((s) => s.status === "running" || s.status === "needs_you" || s.status === "failed") ??
    run.steps.findLast((s) => s.status === "done") ??
    run.steps[0]
  );
}

/** One path, in the order of its steps. `FlowGraph` wraps it where it is long. */
export function graphOf(run: Pick<WorkflowRun, "steps">, noun: Noun): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes = run.steps.map((s, i): GraphNode => ({ id: s.name, label: stepName(s.name, noun), note: s.ms == null ? undefined : stepTime(s.ms, s.ms), column: i, row: 0, state: s.status }));
  const edges = run.steps.slice(1).map((s, i): GraphEdge => ({ source: run.steps[i].name, target: s.name, isBusy: s.status === "running" }));
  return { nodes, edges };
}

export function duration(run: Pick<WorkflowRun, "started_at" | "finished_at">): string | null {
  if (!run.finished_at) return null;
  const took = Math.max(0, utcMs(run.finished_at) - utcMs(run.started_at));
  return stepTime(took, took);
}

/** A published run is written for nobody in particular, so who started it is kept from the loaded copy. */
export const mergeRun = (held: WorkflowRun | undefined, live: WorkflowRun): WorkflowRun => (held ? { ...live, started_by: held.started_by } : live);

/**
 * Loaded and published runs, newest first; the later arrival wins. `seen` is what had been published when the load was
 * asked for: the load is newer than that. A finished copy is never taken back to an unfinished one.
 */
export function mergeRuns(loaded: readonly WorkflowRun[], live: Readonly<Record<string, WorkflowRun>>, seen: Readonly<Record<string, WorkflowRun>> = {}): WorkflowRun[] {
  const byId = new Map(loaded.map((run) => [run.id, run]));
  for (const run of Object.values(live)) {
    const held = byId.get(run.id);
    if (!held || (isOpen(held) && seen[run.id] !== run)) byId.set(run.id, mergeRun(held, run));
  }
  return [...byId.values()].sort((a, b) => utcMs(b.started_at) - utcMs(a.started_at));
}

/** `?run=` holds a run's id, or the trace id a line of the record carries. */
export const findRun = (runs: readonly WorkflowRun[], ref: string): WorkflowRun | undefined => runs.find((r) => r.id === ref || r.trace_id === ref);

/** The settings that say when a job runs. */
export type When = "button" | "after_corrections" | "after_orders" | "every_hours";
export const WHEN_WORDS: Record<When, { label: string; unit: string | null; start: number; min: number; max: number }> = {
  button: { label: "By button only", unit: null, start: 0, min: 0, max: 0 },
  after_corrections: { label: "After corrections", unit: "corrections", start: 10, min: 1, max: 100 },
  after_orders: { label: "After new orders", unit: "orders", start: 100, min: 5, max: 1000 },
  every_hours: { label: "Every few hours", unit: "hours", start: 6, min: 1, max: 168 },
};

export function whenText(when: When, every: number, noun: Noun): { label: string; unit: string | null } {
  const { label, unit } = WHEN_WORDS[when];
  if (when === "after_orders") return { label: `After new ${noun.many}`, unit: every === 1 ? noun.one : noun.many };
  return { label, unit: unit && every === 1 ? unit.slice(0, -1) : unit };
}

/** A number typed into "Every …". Null when nothing was typed or it is the same: an emptied box changes nothing. */
export function typedEvery(typed: string | null, every: number): number | null {
  const next = typed?.trim() ? Number(typed) : NaN;
  return Number.isFinite(next) && next !== every ? next : null;
}

/** The jobs with one job's change already in, so the next change is built on it before the server answers. */
export const withChange = (jobs: readonly Workflow[], kind: Workflow["kind"], body: Pick<Workflow, "is_on" | "settings">): Workflow[] => jobs.map((job) => (job.kind === kind ? { ...job, ...body } : job));

export function whenOf({ is_on, settings }: Pick<Workflow, "is_on" | "settings">): { when: When; every: number } {
  const when = (["after_corrections", "after_orders", "every_hours"] as const).find((key) => settings[key] != null);
  return is_on && when ? { when, every: settings[when]! } : { when: "button", every: 0 };
}

/** Exactly one way of starting by itself, or none; the rest of the settings stay. */
export function withWhen(settings: WorkflowSettings, when: When, every: number): { is_on: boolean; settings: WorkflowSettings } {
  const { min, max } = WHEN_WORDS[when];
  const next: WorkflowSettings = { ...settings, after_corrections: null, after_orders: null, every_hours: null };
  if (when !== "button") next[when] = Math.min(max, Math.max(min, Math.round(every) || min));
  return { is_on: true, settings: next };
}

export function resultOf(run: WorkflowRun): string {
  if (run.status === "running") return "Running now";
  if (run.status === "needs_you") return "Waits for your answer";
  if (run.status === "stopped") return "Stopped before it finished";
  // Every caller ends the sentence itself.
  if (run.status === "failed") return run.steps.find((s) => s.error)?.error?.replace(/\.$/, "") ?? "It stopped with an error";
  const facts = (name: StepName) => (run.steps.find((s) => s.name === name)?.facts ?? {}) as Record<string, unknown>;
  if (run.kind === "clear_queue") {
    const { started, cost_usd, worth_usd } = facts("start_fixes");
    if (typeof started !== "number") return "Done";
    if (!started) return "Started no fix";
    return `Started ${started} ${started === 1 ? "fix" : "fixes"} for ${formatAs("usd", Number(cost_usd) || 0)}, expected to keep ${formatAs("usd", Number(worth_usd) || 0)} safe`;
  }
  if (run.kind === "improve_models") {
    const { live } = facts("go_live");
    if (!Array.isArray(live)) return "Done";
    return live.length ? `Put ${live.length} new ${live.length === 1 ? "model" : "models"} to work` : "No new model was put to work";
  }
  if (run.kind === "health_round") {
    const { score } = facts("check_score");
    const scored = typeof score === "number" ? `the model scored ${Math.round(score)} out of 100` : null;
    const wrong = Object.entries((facts("check_parts").parts ?? {}) as Record<string, string>).flatMap(([part, state]) =>
      state === "slow" || state === "down" ? [`${PART_NAMES[part] ?? "A part"} is ${state === "slow" ? "slow" : "not answering"}`] : [],
    );
    if (facts("test_recovery").zero_loss === false) wrong.push("Something was lost in the recovery drill");
    if (!wrong.length) return scored ? `Checked; ${scored}` : "Checked";
    return [wrong[0], ...wrong.slice(1).map((said) => said.charAt(0).toLowerCase() + said.slice(1)), ...(scored ? [scored] : [])].join("; ");
  }
  if (run.kind === "train_own_ai") return run.steps.find((s) => s.name === "open_to_users")?.status === "done" ? "Finished; it is open to users" : "Finished; it is not open to users";
  return "Done";
}
