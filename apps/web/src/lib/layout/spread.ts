import { clampCenter } from "../scale.ts";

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

/** A group this small would be hidden by its own name. */
const FEW = 3;

/**
 * The centre of a group's name, `word` wide: in the middle of a large group; beside the dots of a small one, or where
 * neither side has room, above or below them.
 */
export function namePlace(dots: readonly { x: number; y: number }[], word: number, width: number, height: number) {
  const xs = dots.map((dot) => dot.x);
  const ys = dots.map((dot) => dot.y);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const middle = clampCenter(mean(xs), word, 0, width);
  if (dots.length > FEW) return { x: middle, y: mean(ys) };
  const after = Math.max(...xs) + 8;
  if (after + word <= width) return { x: after + word / 2, y: mean(ys) };
  const before = Math.min(...xs) - 8;
  if (before - word >= 0) return { x: before - word / 2, y: mean(ys) };
  // Three dots cannot fill a plot, so one of these is always free.
  const free = [Math.min(...ys) - 16, Math.max(...ys) + 16, ...ys.map((y) => y + 16), 8].find((y) => y >= 8 && y <= height - 8 && ys.every((dot) => Math.abs(dot - y) >= 14));
  return { x: middle, y: free ?? mean(ys) };
}
