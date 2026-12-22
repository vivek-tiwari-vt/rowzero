/** Lines of the record turned into sentences, and what the bell counts. */

import type { ActivityKind, ActivityLine, NotificationList } from "./api/types.ts";
import { appInfo } from "./apps/apps.ts";
import { usd } from "./format.ts";

export type Tone = "warn" | "critical" | "safe" | "muted";

/** The kinds that ring the bell: `NOTIFY_KINDS` of apps/api/app/schemas/record.py, which the schema does not publish. */
export const NOTIFY_KINDS = [
  "approval_needed",
  "fix_started",
  "correction_learned",
  "delivery_failed",
  "limit_changed",
  "stop_pressed",
  "stop_released",
  "business_added",
  "benchmark_run",
  "recovery_drill",
  "sign_in_failed",
  "member_joined",
  "role_changed",
  "part_down",
  "part_up",
  "workflow_finished",
  "workflow_failed",
  "workflow_needs_you",
  "model_went_live",
  "score_dropped",
  "own_ai_opened",
  "own_ai_blocked",
  "gpu_started",
  "gpu_stopped",
  "gpu_limit_reached",
  "page_found",
] as const satisfies readonly ActivityKind[];

/** The account page's five names for them. Every kind that rings is in exactly one. */
export const NOTIFY_GROUPS: ReadonlyArray<{ name: string; kinds: ReadonlyArray<(typeof NOTIFY_KINDS)[number]> }> = [
  { name: "Orders and fixes", kinds: ["approval_needed", "fix_started", "correction_learned", "delivery_failed", "business_added", "page_found", "workflow_finished", "workflow_failed", "workflow_needs_you"] },
  { name: "Models", kinds: ["model_went_live", "score_dropped", "benchmark_run"] },
  { name: "Your own AI", kinds: ["own_ai_opened", "own_ai_blocked"] },
  { name: "Money", kinds: ["gpu_started", "gpu_stopped", "gpu_limit_reached"] },
  { name: "People and safety", kinds: ["member_joined", "role_changed", "sign_in_failed", "limit_changed", "stop_pressed", "stop_released", "recovery_drill", "part_down", "part_up"] },
];

/** The muted kinds after `kinds` were all ticked or all unticked. */
export const setMuted = (muted: readonly string[], kinds: readonly string[], wanted: boolean): string[] => {
  const others = muted.filter((kind) => !kinds.includes(kind));
  return wanted ? others : [...others, ...kinds];
};

export const PART_NAMES: Record<string, string> = {
  api: "The service",
  database: "The database",
  model: "The model",
  ai: "The AI that reads and writes",
  apps: "Connected apps",
  storage: "File storage",
};

export interface Facts {
  /** "You", a team member's name, "A visitor", "A member" or "RowZero". */
  who: string;
  /** The problem in plain words, when the line names one. */
  problem: string | null;
  /** The likeliest answer is the fine one, so naming it as the trouble would contradict itself. */
  isFine: boolean;
  /** "$891", when the line holds it. */
  atStake: string | null;
  cost: string | null;
  role: string | null;
  part: string;
  app: string;
  /** "order" and "orders", or what this business calls them; `a` is the one with its article, or its name. */
  a: string;
  one: string;
  many: string;
}

interface Words {
  /** What the kind is called where a person picks which to hear about. */
  name: string;
  tone: Tone;
  page: string;
  say: (facts: Facts) => string;
}

const costing = (facts: Facts) => (facts.cost ? `, costing ${facts.cost}` : "");

const KINDS: Record<ActivityKind, Words> = {
  order_checked: { name: "An order was checked", tone: "muted", page: "/app/orders", say: (f) => `${f.a.charAt(0).toUpperCase()}${f.a.slice(1)} was checked${f.problem ? `: ${f.problem}` : ""}${f.atStake && f.atStake !== "$0" ? `, ${f.atStake} at stake` : ""}` },
  approval_needed: {
    name: "Something needs your OK",
    tone: "warn",
    page: "/app/inbox",
    say: (f) =>
      f.isFine
        ? `Probably fine, but ${f.atStake ? `${f.atStake} at stake: ` : ""}needs your OK`
        : `${f.problem ?? `A risky ${f.one}`}${f.atStake ? `, ${f.atStake} at stake,` : ""} needs your OK`,
  },
  fix_started: { name: "A fix started by itself", tone: "safe", page: "/app/orders", say: (f) => `Started a fix${f.problem ? ` for: ${f.problem}` : ""}${costing(f)}` },
  fix_approved: { name: "A fix was approved", tone: "safe", page: "/app/inbox", say: (f) => `${f.who} approved a fix${costing(f)}` },
  fix_declined: { name: "A fix was declined", tone: "muted", page: "/app/inbox", say: (f) => `${f.who} declined a fix` },
  correction_learned: { name: "A correction was saved as an example", tone: "safe", page: "/app/results", say: (f) => `${f.who} corrected ${f.a}, and it was saved as an example` },
  delivery_sent: { name: "An app was told", tone: "muted", page: "/app/apps", say: (f) => `Sent to ${f.app}` },
  delivery_failed: { name: "Sending to an app failed", tone: "critical", page: "/app/apps", say: (f) => `Could not send to ${f.app}` },
  delivery_not_connected: { name: "An app is not connected", tone: "muted", page: "/app/apps", say: (f) => `Not sent: ${f.app} is not connected` },
  delivery_not_sent: { name: "A message was held back", tone: "muted", page: "/app/apps", say: (f) => `Not sent to ${f.app}: it was held back` },
  page_found: { name: "An official page was found", tone: "muted", page: "/app/apps", say: (f) => `Found an official page${f.problem ? ` about: ${f.problem}` : ""}` },
  suggestion_refused: { name: "A suggested rule was refused", tone: "muted", page: "/app/automations", say: (f) => `${f.who} said no to a suggested rule` },
  automation_added: { name: "A rule was added", tone: "muted", page: "/app/automations", say: (f) => `${f.who} added a rule` },
  automation_changed: { name: "A rule was changed", tone: "muted", page: "/app/automations", say: (f) => `${f.who} changed the rules` },
  automation_removed: { name: "A rule was removed", tone: "muted", page: "/app/automations", say: (f) => `${f.who} removed a rule` },
  limit_changed: { name: "The limit for acting alone changed", tone: "warn", page: "/app/automations", say: (f) => `${f.who} changed what it may do alone` },
  rules_changed: { name: "The written rules changed", tone: "muted", page: "/app/automations", say: (f) => `${f.who} changed the rules it follows` },
  example_switched: { name: "An example was switched", tone: "muted", page: "/app/results", say: (f) => `${f.who} switched an example on or off` },
  stop_pressed: { name: "Everything was stopped", tone: "critical", page: "/app/automations", say: (f) => `${f.who} stopped everything` },
  stop_released: { name: "It was started again", tone: "safe", page: "/app/automations", say: (f) => `${f.who} started it again` },
  app_switched: { name: "An app was switched", tone: "muted", page: "/app/apps", say: (f) => `${f.who} switched a connected app on or off` },
  replay_started: { name: "Orders started arriving", tone: "muted", page: "/app/orders", say: (f) => `${f.who} started the incoming ${f.many}` },
  replay_paused: { name: "Orders paused", tone: "muted", page: "/app/orders", say: (f) => `${f.who} paused the incoming ${f.many}` },
  replay_reset: { name: "Orders began again", tone: "muted", page: "/app/orders", say: (f) => `${f.who} began the ${f.many} again` },
  business_added: { name: "A business was added", tone: "safe", page: "/app", say: (f) => `${f.who} added a business` },
  business_removed: { name: "A business was removed", tone: "muted", page: "/app", say: (f) => `${f.who} removed a business` },
  benchmark_run: { name: "A comparison with other tools finished", tone: "safe", page: "/app/proof", say: () => "The comparison with other tools finished" },
  recovery_drill: { name: "A recovery drill ran", tone: "muted", page: "/app/proof", say: () => "A drill checked that it recovers when a machine is lost" },
  investigation_run: { name: "An order was investigated", tone: "muted", page: "/app/record", say: (f) => `${f.who} had ${f.a} looked into` },
  screen_written: { name: "A screen was written", tone: "muted", page: "/app/ask", say: (f) => `${f.who} had a screen written` },
  screen_saved: { name: "A screen was saved", tone: "muted", page: "/app/ask", say: (f) => `${f.who} saved a screen` },
  screen_deleted: { name: "A screen was deleted", tone: "muted", page: "/app/ask", say: (f) => `${f.who} deleted a screen` },
  signed_up: { name: "An account was created", tone: "muted", page: "/app/team", say: (f) => `${f.who} created an account` },
  signed_in: { name: "Someone signed in", tone: "muted", page: "/app/account", say: (f) => `${f.who} signed in` },
  sign_in_failed: { name: "A sign-in failed", tone: "critical", page: "/app/account", say: () => "A sign-in with a wrong password was refused" },
  signed_out: { name: "Someone signed out", tone: "muted", page: "/app/account", say: (f) => `${f.who} signed out` },
  password_changed: { name: "A password was changed", tone: "muted", page: "/app/account", say: (f) => `${f.who} changed a password` },
  invite_created: { name: "An invite was made", tone: "muted", page: "/app/team", say: (f) => `${f.who} made an invite${f.role ? ` for the ${f.role} role` : ""}` },
  member_joined: { name: "Someone joined the team", tone: "safe", page: "/app/team", say: (f) => `${f.who} joined the team` },
  member_removed: { name: "Someone left the team", tone: "muted", page: "/app/team", say: () => "A person left the team" },
  role_changed: { name: "A role changed", tone: "warn", page: "/app/team", say: (f) => `${f.who} changed a role${f.role ? ` to ${f.role}` : ""}` },
  profile_changed: { name: "Details were changed", tone: "muted", page: "/app/account", say: (f) => `${f.who} changed their details` },
  team_renamed: { name: "The team was renamed", tone: "muted", page: "/app/team", say: (f) => `${f.who} renamed the team` },
  invite_withdrawn: { name: "An invite was withdrawn", tone: "muted", page: "/app/team", say: (f) => `${f.who} withdrew an invite` },
  part_down: { name: "A part stopped working", tone: "critical", page: "/app/record", say: (f) => `${f.part} stopped answering` },
  part_up: { name: "A part is working again", tone: "safe", page: "/app/record", say: (f) => `${f.part} is working again` },
  workflow_changed: { name: "A workflow was changed", tone: "muted", page: "/app/automations", say: (f) => `${f.who} changed a workflow` },
  workflow_started: { name: "A workflow started", tone: "muted", page: "/app/automations", say: () => "A workflow started" },
  workflow_finished: { name: "A workflow finished", tone: "safe", page: "/app/automations", say: () => "A workflow finished" },
  workflow_failed: { name: "A workflow failed", tone: "critical", page: "/app/automations", say: () => "A workflow stopped with an error" },
  workflow_needs_you: { name: "A workflow needs you", tone: "warn", page: "/app/automations", say: () => "A workflow is waiting for your answer" },
  model_went_live: { name: "A new model went live", tone: "safe", page: "/app/models", say: () => "A new model is now in use" },
  model_refit_differs: { name: "A model answers differently now", tone: "warn", page: "/app/models", say: () => "The model in use answers a little differently than when it was tested" },
  score_dropped: { name: "The model's score fell", tone: "critical", page: "/app/models", say: () => "The model in use now scores lower than before" },
  own_ai_added: { name: "Your own AI was added", tone: "muted", page: "/app/own-ai", say: (f) => `${f.who} added an AI of your own` },
  own_ai_removed: { name: "Your own AI was removed", tone: "muted", page: "/app/own-ai", say: (f) => `${f.who} removed an AI of your own` },
  examples_added: { name: "Examples were added", tone: "muted", page: "/app/own-ai", say: (f) => `${f.who} added examples to learn from` },
  own_ai_opened: { name: "Your own AI was opened to users", tone: "safe", page: "/app/own-ai", say: () => "An AI of your own is open to users" },
  own_ai_blocked: { name: "Your own AI was held back", tone: "critical", page: "/app/own-ai", say: () => "An AI of your own was held back from users" },
  gpu_started: { name: "A rented machine started", tone: "warn", page: "/app/own-ai", say: () => "A rented machine started, and is being paid for" },
  gpu_stopped: { name: "A rented machine stopped", tone: "safe", page: "/app/own-ai", say: () => "A rented machine stopped" },
  gpu_limit_reached: { name: "The spending limit was reached", tone: "critical", page: "/app/own-ai", say: () => "A rented machine reached its spending limit" },
  hub_connected: { name: "Hugging Face was connected", tone: "muted", page: "/app/own-ai", say: (f) => `${f.who} connected Hugging Face` },
  hub_disconnected: { name: "Hugging Face was disconnected", tone: "muted", page: "/app/own-ai", say: (f) => `${f.who} disconnected Hugging Face` },
};

/** A newer server may send a kind this build has no words for. */
export const isKnownKind = (kind: string): boolean => Object.hasOwn(KINDS, kind);
export const kindName = (kind: ActivityKind): string => KINDS[kind].name;
/** An error: its toast stays until closed, so no limit on newer lines may push it out. */
export const isCritical = (kind: ActivityKind): boolean => Object.hasOwn(KINDS, kind) && KINDS[kind].tone === "critical";

export interface Notice {
  id: string;
  at: string;
  text: string;
  tone: Tone;
  /** The page that shows more, and the business the line is about. */
  page: string;
  slug: string | null;
  /** "Order 168", on a line about one order. */
  order?: string;
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const money = (value: unknown): string | null => (typeof value === "number" && Number.isFinite(value) ? usd(value) : null);

export function actorName({ actor }: Pick<ActivityLine, "actor">): string {
  if (actor.is_you) return "You";
  if (actor.name) return actor.name;
  return actor.kind === "system" ? "RowZero" : actor.kind === "guest" ? "A visitor" : "A member";
}

/** A line about one workflow run opens it: the run is found by its trace id. A run of an own AI lives with that AI. */
function pageOf({ kind, trace_id, details }: ActivityLine, page: string): string {
  if (!/^workflow_(started|finished|failed|needs_you)$/.test(kind)) return page;
  if (details.workflow === "train_own_ai") return "/app/own-ai";
  return trace_id ? `${page}?run=${encodeURIComponent(trace_id)}` : page;
}

/**
 * `problemName` turns a stored problem name into the business's plain words; `noun` is what that business calls a row.
 * `about` holds what only the business's words know of this line: its order's name, and whether its problem is the fine one.
 */
export function notice(
  line: ActivityLine,
  problemName: (slug: string | null, key: string) => string,
  noun: { one: string; many: string },
  about: { order?: string; isFine?: boolean } = {},
): Notice {
  const words = KINDS[line.kind];
  const { details } = line;
  const problem = text(details.problem);
  const part = text(details.part);
  const app = text(details.app);
  const facts: Facts = {
    who: actorName(line),
    problem: problem ? problemName(line.workspace_slug ?? null, problem) : null,
    isFine: about.isFine ?? false,
    atStake: money(details.at_stake_usd),
    cost: money(details.cost_usd),
    role: text(details.role),
    part: (part && PART_NAMES[part]) || "A part",
    app: app ? appInfo(app).name : "an app",
    a: about.order ?? `${/^[aeiou]/i.test(noun.one) ? "an" : "a"} ${noun.one}`,
    one: noun.one,
    many: noun.many,
  };
  return { id: line.id, at: line.created_at, text: words.say(facts), tone: words.tone, page: pageOf(line, words.page), slug: line.workspace_slug ?? null, ...(about.order ? { order: about.order } : {}) };
}

/** The stored list with what arrived live on top: only kinds that ring, none muted, none twice, newest first. */
export function mergeLines(stored: readonly ActivityLine[], live: readonly ActivityLine[], muted: readonly string[]): ActivityLine[] {
  const seen = new Set(stored.map((line) => line.id));
  const fresh = live.filter((line) => (NOTIFY_KINDS as readonly string[]).includes(line.kind) && !seen.has(line.id));
  // A newer server may send a kind this build has no words for: it is left out rather than breaking the frame.
  return [...fresh, ...stored].filter((line) => Object.hasOwn(KINDS, line.kind) && !muted.includes(line.kind)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/**
 * Once the panel has been opened (`seenAt`) only newer lines count. Before that, the server's count over everything
 * stored, plus what arrived live on top of it.
 */
export function unreadCount(list: NotificationList | null, merged: readonly ActivityLine[], seenAt: string | null): number {
  if (seenAt) return merged.filter((line) => Date.parse(line.created_at) > Date.parse(seenAt)).length;
  if (!list) return merged.length;
  const stored = new Set(list.items.map((line) => line.id));
  return list.unread + merged.filter((line) => !stored.has(line.id)).length;
}

/** The stored list without the lines that are not shown, which its unread count leaves out too. */
export function withoutLines(list: NotificationList, isShown: (line: ActivityLine) => boolean): NotificationList {
  const since = list.seen_at ? Date.parse(list.seen_at) : -Infinity;
  const hidden = list.items.filter((line) => !isShown(line) && Date.parse(line.created_at) > since).length;
  return { ...list, items: list.items.filter(isShown), unread: Math.max(0, list.unread - hidden) };
}

/** The first `limit` lines that are not errors, and every error, in the order given. */
export function capLines(lines: readonly ActivityLine[], limit: number): ActivityLine[] {
  let others = 0;
  return lines.filter((line) => isCritical(line.kind) || (others += 1) <= limit);
}

/** What arrived, newest first, less the dismissed: three show and the rest wait behind. At most 20 wait, errors aside. */
export const toastLines = (live: readonly ActivityLine[], muted: readonly string[], dismissed: ReadonlySet<string>): ActivityLine[] =>
  capLines(
    mergeLines([], live, muted).filter((line) => !dismissed.has(line.id)),
    20,
  );

/**
 * Marks everything as seen by the server's clock, which stamps the lines; the browser's may run ahead or behind.
 * `newest` stands in until the server answers.
 */
export async function markRead(newest: string | undefined, ask: () => Promise<{ seen_at?: string | null }>, keep: (seenAt: string) => void): Promise<void> {
  if (newest) keep(newest);
  const { seen_at } = await ask();
  if (seen_at) keep(seen_at);
}
