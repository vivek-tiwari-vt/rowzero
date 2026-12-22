import { wordsFor } from "./labels/index.ts";

/** How apps/api names the sample team's private copy of a demo business. */
const COPY = " (your copy)";

/** For a list whose heading already says these are the team's own. */
export const plainName = (name: string): string => name.replace(COPY, "");

interface Business {
  slug: string;
  name: string;
  industry_template: string | null;
  is_yours: boolean;
}

/** A demo business, and a copy of one, goes by its plain name; one someone added keeps the name they gave it. */
export function businessName({ slug, name, industry_template, is_yours }: Business): string {
  if (!is_yours) return wordsFor(slug).business;
  return industry_template && name.endsWith(COPY) ? `${wordsFor(industry_template).business}${COPY}` : name;
}
