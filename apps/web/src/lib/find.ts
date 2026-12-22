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
