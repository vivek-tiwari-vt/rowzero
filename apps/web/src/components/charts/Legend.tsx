import type { LegendItem } from "@/lib/charts";
import { Swatch, type SwatchMark } from "./Swatch";

export function Legend({ items }: { items: readonly (Omit<LegendItem, "mark"> & { mark?: SwatchMark })[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-dense text-secondary">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <Swatch color={item.color} mark={item.mark} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
