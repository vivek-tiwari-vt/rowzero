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

/** Squarified treemap (Bruls, Huizing and van Wijk): areas in proportion to value, largest first. Values of zero or less have no area. */
export function squarify<T extends Item>(items: readonly T[], box: Rect): (Rect & { item: T })[] {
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
