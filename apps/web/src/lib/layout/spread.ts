/**
 * Positions as near the wanted ones as they can be while at least `gap` apart and inside `from` to `to`, in the
 * order given: neighbours that would touch share a group centred on what they wanted. When they cannot all fit they
 * are shared out evenly.
 */
export function spread(wanted: readonly number[], gap: number, from: number, to: number): number[] {
  const order = wanted.map((_, index) => index).sort((a, b) => wanted[a] - wanted[b]);
  const room = order.length > 1 ? Math.min(gap, (to - from) / (order.length - 1)) : gap;
  // With each place's share of the gaps taken off, "apart" is just "not falling": merge neighbours that fall.
  const groups: { sum: number; count: number }[] = [];
  order.forEach((index, i) => {
    let group = { sum: wanted[index] - i * room, count: 1 };
    for (let last = groups.at(-1); last && last.sum / last.count >= group.sum / group.count; last = groups.at(-1)) {
      group = { sum: group.sum + last.sum, count: group.count + last.count };
      groups.pop();
    }
    groups.push(group);
  });
  const highest = to - (order.length - 1) * room;
  const starts = groups.flatMap(({ sum, count }) => Array<number>(count).fill(Math.max(from, Math.min(highest, sum / count))));
  const out = wanted.map(() => 0);
  order.forEach((index, i) => (out[index] = starts[i] + i * room));
  return out;
}
