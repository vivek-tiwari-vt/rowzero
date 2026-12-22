/** What the search box offers, narrowed by what was typed: every word must appear, and names that start with it come first. */
export function find<T extends { label: string }>(items: readonly T[], query: string, limit = 8): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items.slice(0, limit);
  const rank = (label: string) => (label.startsWith(words.join(" ")) ? 0 : 1);
  return items
    .map((item) => ({ item, label: item.label.toLowerCase() }))
    .filter(({ label }) => words.every((word) => label.includes(word)))
    .sort((a, b) => rank(a.label) - rank(b.label))
    .slice(0, limit)
    .map(({ item }) => item);
}

/** The same search under headings: the groups in the given order, each narrowed by itself, empty ones left out. */
export const findGroups = <T extends { label: string; group: string }>(items: readonly T[], query: string, groups: readonly string[], limit = 5): Array<{ group: string; items: T[] }> =>
  groups.map((group) => ({ group, items: find(items.filter((item) => item.group === group), query, limit) })).filter((found) => found.items.length > 0);
