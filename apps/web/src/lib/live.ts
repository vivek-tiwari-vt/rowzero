/** The one line in the top bar that says whether things are running. A part that is down is said here and nowhere else. */

import { PART_NAMES } from "./activity.ts";
import type { Part } from "./api/types.ts";
import type { Connection } from "./stream.ts";

export interface LiveState {
  text: string;
  tone: "safe" | "warn" | "muted";
}

export function liveState(connection: Connection, parts: readonly Pick<Part, "part" | "state">[]): LiveState {
  if (connection === "connecting") return { text: "Connecting", tone: "muted" };
  if (connection === "reconnecting") return { text: "Reconnecting", tone: "warn" };
  const down = parts.filter((part) => part.state === "down");
  if (down.length === 1) return { text: `${PART_NAMES[down[0]!.part]}: not answering`, tone: "warn" };
  if (down.length > 1) return { text: `${down.length} parts not answering`, tone: "warn" };
  return { text: "Live", tone: "safe" };
}
