import { useState } from "react";
import { Select } from "@/components/ui/Select";
import type { OrderContext } from "@/hooks/useOrderContext";
import type { ColumnProfile } from "@/lib/api/types";
import { columnName, valueText } from "@/lib/labels";
import { sliderRange } from "@/lib/orders/change";

interface Props {
  column: ColumnProfile;
  context: OrderContext;
  /** What the order really has, and what is being tried. */
  own: unknown;
  value: unknown;
  /** The same column over the listed orders, to size a slider. */
  seen: readonly number[];
  onChange: (value: string | number) => void;
}

/** One value as a control: a slider over the usual range for a number, choices for a name. */
export function ValueControl({ column, context, own, value, seen, onChange }: Props) {
  const { words } = context;
  const name = columnName(words, column.name);
  const usual = context.usual.find((shape) => shape.column === column.name);
  const changed = String(value) !== String(own);
  // Fixed when first drawn: orders that arrive later must not move the thumb under the pointer.
  const [range] = useState(() => sliderRange(typeof own === "number" ? own : 0, seen, usual?.high ?? null));

  if (column.kind === "numeric" && typeof own === "number") {
    const place = (point: number) => `${Math.min(100, Math.max(0, ((point - range.min) / (range.max - range.min)) * 100))}%`;
    return (
      <label className="flex flex-col gap-1">
        <span className="flex justify-between gap-2 text-dense">
          <span className="text-secondary">{name}</span>
          <span className={changed ? "num font-medium text-accent-text" : "num text-primary"}>{valueText(words, column.name, value)}</span>
        </span>
        <span className="relative flex h-6 items-center max-md:h-toolbar">
          {usual?.low != null && usual.high != null ? (
            <span aria-hidden title="Usual range" className="absolute h-2 rounded-sm bg-accent-soft" style={{ left: place(usual.low), width: `calc(${place(usual.high)} - ${place(usual.low)})`, minWidth: 4 }} />
          ) : null}
          <input type="range" min={range.min} max={range.max} step={range.step} value={Number(value)} aria-valuetext={valueText(words, column.name, value)} onChange={(event) => onChange(Number(event.target.value))} className="relative w-full accent-accent-text" />
        </span>
      </label>
    );
  }

  const known = [...(column.values ?? []), own as string | number];
  if (usual?.commonest != null) known.push(usual.commonest);
  const options = [...new Map(known.map((entry) => [String(entry), entry])).values()];
  return (
    <div className="flex flex-col gap-1">
      <span className="text-dense text-secondary">{name}</span>
      <Select
        label={name}
        value={String(value)}
        options={options.map((entry) => ({ value: String(entry), label: valueText(words, column.name, entry) }))}
        onChange={(text) => onChange(options.find((entry) => String(entry) === text) ?? text)}
      />
    </div>
  );
}
