import { stripPlaces } from "@/lib/orders/standout";

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/** A 64 px line, a band for the usual range, a dot for this order. The words beside it say the value. */
export function ValueStrip({ value, low, high }: { value: number; low: number; high: number }) {
  const { from, to, at } = stripPlaces(value, low, high);
  return (
    <span aria-hidden className="relative inline-block h-2 w-18 shrink-0">
      <span className="absolute inset-x-0 top-1 border-t border-strong" />
      <span className="absolute inset-y-0.5 rounded-sm bg-subtle" style={{ left: percent(from), width: percent(to - from), minWidth: 4 }} />
      <span className="move absolute top-0.5 size-dot -translate-x-1/2 rounded-full bg-series-1" style={{ left: percent(at) }} />
    </span>
  );
}
