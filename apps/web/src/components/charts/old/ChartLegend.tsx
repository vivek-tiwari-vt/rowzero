import { cssVar } from "@/lib/palette";

/** Legend row above a plot: an 8 px dot and the name in secondary text. The dot wears the series colour, the text never does. */
export function ChartLegend({ items }: { items: readonly { label: string; token: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 pb-2 text-dense text-secondary">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ background: cssVar(item.token) }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
