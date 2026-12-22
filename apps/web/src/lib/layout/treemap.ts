import { CHAR } from "../charts.ts";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Item {
  id: string;
  value: number;
}

const worst = (areas: readonly number[], side: number) => {
  const sum = areas.reduce((a, b) => a + b, 0);
  return Math.max((side * side * Math.max(...areas)) / (sum * sum), (sum * sum) / (side * side * Math.min(...areas)));
};

/**
 * Squarified treemap (Bruls, Huizing and van Wijk): areas in proportion to value, largest first. Values of zero or less
 * have no area. No box is thinner than `min`: the smallest are counted as larger, in doubling steps, until none is.
 */
export function squarify<T extends Item>(items: readonly T[], box: Rect, min = 0): (Rect & { item: T })[] {
  const sum = items.reduce((all, item) => all + Math.max(0, item.value), 0);
  let out = place(items, box);
  // shortcut: hundreds of boxes in a small space stay thin even when all are equal; fold them into one if that shows up.
  for (let floor = 0.005; floor < 2 && out.some((rect) => Math.min(rect.width, rect.height) < min - 1e-6); floor *= 2) {
    const raised = items.filter((item) => item.value > 0).map((item) => ({ id: item.id, value: Math.max(item.value, floor * sum), item }));
    out = place(raised, box).map((rect) => ({ ...rect, item: rect.item.item }));
  }
  return out;
}

function place<T extends Item>(items: readonly T[], box: Rect): (Rect & { item: T })[] {
  const sorted = items.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, item) => sum + item.value, 0);
  if (!total || box.width <= 0 || box.height <= 0) return [];
  const areas = sorted.map((item) => (item.value / total) * box.width * box.height);
  const out: (Rect & { item: T })[] = [];
  let { x, y, width, height } = box;
  for (let start = 0; start < sorted.length; ) {
    const side = Math.min(width, height);
    let end = start + 1;
    while (end < sorted.length && worst(areas.slice(start, end + 1), side) <= worst(areas.slice(start, end), side)) end += 1;
    const sum = areas.slice(start, end).reduce((a, b) => a + b, 0);
    const tall = width >= height;
    const thick = sum / side;
    let along = 0;
    for (let i = start; i < end; i += 1) {
      const long = areas[i] / thick;
      out.push({ item: sorted[i], ...(tall ? { x, y: y + along, width: thick, height: long } : { x: x + along, y, width: long, height: thick }) });
      along += long;
    }
    if (tall) [x, width] = [x + thick, Math.max(0, width - thick)];
    else [y, height] = [y + thick, Math.max(0, height - thick)];
    start = end;
  }
  return out;
}

/**
 * Which lines of a box `width` by `height` are printed, 8 px in from its edge: the name first, then the figure, then the
 * fix. From 96 px on the first line is printed even when it has to be cut.
 */
export function boxWords(width: number, height: number, group: string | null, fix: string, figure: string) {
  const fits = (text: string) => width >= text.length * CHAR.micro + 16;
  const title = group !== null && fits(group) ? group : null;
  const order = title !== null ? (["title", "figure", "fix"] as const) : (["fix", "figure"] as const);
  const words = { title: title ?? "", fix, figure };
  const lines = fits(words[order[0]]) || width >= 96 ? order.filter((key, index) => index === 0 || fits(words[key])).slice(0, Math.max(0, Math.floor((height - 16) / 16))) : [];
  const shows = (key: "title" | "fix" | "figure") => (lines as string[]).includes(key);
  return { title: shows("title"), fix: shows("fix"), figure: shows("figure") };
}
