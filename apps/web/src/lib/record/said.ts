import { isKnownKind, notice } from "../activity.ts";
import type { ActivityLine } from "../api/types.ts";
import { problemOf, wordsFor } from "../labels/index.ts";

/** A stored line in its business's words; nothing for a kind this build has no words for. */
export function said(line: ActivityLine) {
  if (!isKnownKind(line.kind)) return [];
  const words = wordsFor(line.workspace_slug ?? "");
  const { problem } = line.details;
  // Nothing of a fine order is at stake.
  const isFine = line.kind === "order_checked" && typeof problem === "string" && problemOf(words, problem).safe;
  return [notice(isFine ? { ...line, details: { ...line.details, at_stake_usd: null } } : line, (_, key) => problemOf(words, key).name, words.noun)];
}
