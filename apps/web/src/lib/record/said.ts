import { notice } from "../activity.ts";
import type { ActivityLine } from "../api/types.ts";
import { problemOf, rowName, wordsFor, type IndustryWords } from "../labels/index.ts";

/** A line as a sentence in one business's words. */
export function noticeIn(line: ActivityLine, words: IndustryWords) {
  const { problem } = line.details;
  const isFine = typeof problem === "string" && problemOf(words, problem).safe;
  // Nothing of a fine order that was only checked is at stake.
  const shown = isFine && line.kind === "order_checked" ? { ...line, details: { ...line.details, at_stake_usd: null } } : line;
  const order = line.external_row_id ? rowName(words, line.external_row_id) : undefined;
  return notice(shown, (_, key) => problemOf(words, key).name, words.noun, { isFine, order });
}

/**
 * The words for a line: those of the business on screen where the line is its own, else those of its template, which a
 * private copy's slug does not tell.
 */
export function wordsOfLine(line: ActivityLine, active: { slug: string; words: IndustryWords }, businesses: readonly { slug: string; industry_template: string | null }[]): IndustryWords {
  const slug = line.workspace_slug;
  if (!slug || slug === active.slug) return active.words;
  return wordsFor(businesses.find((one) => one.slug === slug)?.industry_template ?? slug);
}
