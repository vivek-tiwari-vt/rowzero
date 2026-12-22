/** Things that happened, as the pins of a trend chart take them. */
import { notice } from "./activity.ts";
import type { ActivityLine } from "./api/types.ts";
import { utcMs } from "./format.ts";
import type { Moment } from "./layout/moments.ts";

const NAMES: Partial<Record<ActivityLine["kind"], string>> = {
  limit_changed: "Limit changed",
  rules_changed: "Rules changed",
  stop_pressed: "Stopped",
  stop_released: "Started again",
  correction_learned: "Learned",
  model_went_live: "New model",
  score_dropped: "Score fell",
};

export const MOMENT_KINDS = Object.keys(NAMES) as ActivityLine["kind"][];

export const momentsOf = (lines: readonly ActivityLine[], problemName: (slug: string | null, key: string) => string, noun: { one: string; many: string }): Moment[] =>
  lines.flatMap((line) => {
    const name = NAMES[line.kind];
    return name ? [{ id: line.id, at: utcMs(line.created_at), name, text: notice(line, problemName, noun).text }] : [];
  });
