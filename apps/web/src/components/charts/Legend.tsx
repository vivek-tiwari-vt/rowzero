import type { LegendItem } from "@/lib/charts";
import { Swatch, type SwatchMark } from "./Swatch";

export function Legend({ items }: { items: readonly (Omit<LegendItem, "mark"> & { mark?: SwatchMark })[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-dense text-secondary">
      {/* Focusable, so the keyboard can raise a name's marks as the pointer does. */}
      {items.map((item) => (
        <li key={item.label} tabIndex={0} data-legend={item.color} className="flex min-h-6 items-center gap-2 rounded-sm">
          <Swatch color={item.color} mark={item.mark} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
