/** The one line in the top bar that says whether things are running. A part that is down is said here and nowhere else. */

import { PART_NAMES } from "./activity.ts";
import type { ActivityLine, Part } from "./api/types.ts";
import type { Connection } from "./stream.ts";

export interface LiveState {
  text: string;
  tone: "safe" | "warn" | "muted";
}

/**
 * A part that never answered was never connected, which is no fault. It has answered if a kept check says so, or if
 * its state began after another part's: every round stores all parts together, and 30 days are kept.
 * shortcut: it reads as not connected when every other part changed after it went down, or it was down all 30 days; the API needs a "last answered" time then.
 */
export function heard(parts: readonly Part[]): Part[] {
  const oldest = Math.min(...parts.flatMap((part) => (part.since ? [Date.parse(part.since)] : [])));
  const answered = (part: Part) => part.uptime.some((bar) => bar.running > 0) || (part.since !== null && Date.parse(part.since) > oldest);
  return parts.map((part) => (part.state === "down" && !answered(part) ? { ...part, state: "not_connected", detail: "Not connected" } : part));
}

/** A "stopped answering" line about a part that was never connected is not news. */
export const isRealLine = (line: Pick<ActivityLine, "kind" | "details">, parts: readonly Pick<Part, "part" | "state">[]): boolean =>
  line.kind !== "part_down" || !parts.some((part) => part.part === line.details.part && part.state === "not_connected");

export function liveState(connection: Connection, parts: readonly Pick<Part, "part" | "state">[]): LiveState {
  if (connection === "connecting") return { text: "Connecting", tone: "muted" };
  if (connection === "reconnecting") return { text: "Reconnecting", tone: "warn" };
  const down = parts.filter((part) => part.state === "down");
  if (down.length === 1) return { text: `${PART_NAMES[down[0]!.part]}: not answering`, tone: "warn" };
  if (down.length > 1) return { text: `${down.length} parts not answering`, tone: "warn" };
  return { text: "Live", tone: "safe" };
}
