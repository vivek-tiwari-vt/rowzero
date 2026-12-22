/** `href` with these parameters set, or removed where the value is null. The others stay. */
export function addressWith(href: string, changes: Readonly<Record<string, string | null>>): string {
  const url = new URL(href);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  return url.toString();
}

/**
 * How a change of what is open enters the history. Null writes nothing: nothing changes, or the person has left
 * the page that asks, as they may have during an await. `missing`: the address names something that is not there,
 * so nothing is open and what opens now gets its own entry.
 */
export function openStep(path: string, page: string, now: string | null, next: string | null, missing: boolean): "push" | "replace" | null {
  if (path !== page || next === now) return null;
  return now === null || (missing && next !== null) ? "push" : "replace";
}

/** What belongs to one business and must not follow the visitor to another. */
export const OF_ONE_BUSINESS = ["order", "run", "problem", "status", "ai", "screen", "job", "chart"] as const;
