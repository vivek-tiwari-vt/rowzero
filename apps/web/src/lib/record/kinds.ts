import type { ActivityKind } from "../api/types.ts";

export type KindGroup = "orders" | "apps" | "rules" | "models" | "people" | "problems";

export const KIND_GROUPS: ReadonlyArray<{ value: KindGroup | "all"; label: string }> = [
  { value: "all", label: "Everything" },
  { value: "orders", label: "Orders and fixes" },
  { value: "apps", label: "Apps" },
  { value: "rules", label: "Rules and safety" },
  { value: "models", label: "Models and your own AI" },
  { value: "people", label: "People and accounts" },
  { value: "problems", label: "Failures" },
];

/** Typed over every kind, so a new one does not compile until it has a group. */
const GROUP: Record<ActivityKind, KindGroup> = {
  order_checked: "orders",
  approval_needed: "orders",
  fix_started: "orders",
  fix_approved: "orders",
  fix_declined: "orders",
  correction_learned: "orders",
  replay_started: "orders",
  replay_paused: "orders",
  replay_reset: "orders",
  business_added: "orders",
  business_removed: "orders",
  investigation_run: "orders",
  screen_written: "orders",
  screen_saved: "orders",
  screen_deleted: "orders",
  workflow_changed: "rules",
  workflow_started: "orders",
  workflow_finished: "orders",
  workflow_needs_you: "orders",
  delivery_sent: "apps",
  delivery_not_connected: "apps",
  delivery_not_sent: "apps",
  page_found: "apps",
  app_switched: "apps",
  hub_connected: "apps",
  hub_disconnected: "apps",
  automation_added: "rules",
  automation_changed: "rules",
  automation_removed: "rules",
  suggestion_refused: "rules",
  limit_changed: "rules",
  rules_changed: "rules",
  example_switched: "rules",
  stop_pressed: "rules",
  stop_released: "rules",
  benchmark_run: "models",
  recovery_drill: "models",
  model_went_live: "models",
  model_refit_differs: "models",
  score_dropped: "models",
  own_ai_added: "models",
  own_ai_removed: "models",
  examples_added: "models",
  own_ai_opened: "models",
  gpu_started: "models",
  gpu_stopped: "models",
  signed_up: "people",
  signed_in: "people",
  signed_out: "people",
  password_changed: "people",
  invite_created: "people",
  invite_withdrawn: "people",
  member_joined: "people",
  member_removed: "people",
  role_changed: "people",
  profile_changed: "people",
  team_renamed: "people",
  delivery_failed: "problems",
  workflow_failed: "problems",
  sign_in_failed: "problems",
  part_down: "problems",
  part_up: "problems",
  own_ai_blocked: "problems",
  gpu_limit_reached: "problems",
};

/** A failed sending is looked for under both. */
const ALSO: Partial<Record<KindGroup, ActivityKind[]>> = { apps: ["delivery_failed"] };

/** The kinds to ask the API for; none means every kind. */
export const kindsOf = (group: KindGroup | "all"): ActivityKind[] =>
  group === "all" ? [] : [...(Object.keys(GROUP) as ActivityKind[]).filter((kind) => GROUP[kind] === group), ...(ALSO[group] ?? [])];

/** What counts as something going wrong. A part working again is not one. */
export const WRONG_KINDS: readonly ActivityKind[] = kindsOf("problems").filter((kind) => kind !== "part_up");
