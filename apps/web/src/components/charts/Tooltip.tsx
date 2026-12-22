import type { TipState } from "@/hooks/useTip";
import { placeTip } from "@/lib/scale";
import { Swatch } from "./Swatch";

/** Beside the pointer, or the focused mark, and never outside the chart. */
export function Tooltip({ tip }: { tip: TipState }) {
  return (
    <div
      // Placed after measuring itself, so it can flip and clamp.
      ref={(node) => {
        const box = node?.offsetParent;
        if (!node || !box) return;
        const { left, top } = placeTip(tip, { width: node.offsetWidth, height: node.offsetHeight }, { width: box.clientWidth, height: box.clientHeight });
        node.style.left = `${left}px`;
        node.style.top = `${top}px`;
      }}
      className="pointer-events-none absolute left-0 top-0 z-50 flex w-max max-w-full flex-col gap-1 rounded-md bg-elevated p-2 text-dense shadow-float"
    >
      <p className="font-medium text-primary">{tip.label}</p>
      {tip.rows.map((row, index) => (
        <p key={index} className="flex items-center gap-2 text-secondary">
          {row.color ? <Swatch color={row.color} /> : null}
          {row.label}
          <span className="num ml-auto pl-2 text-primary">{row.value}</span>
        </p>
      ))}
    </div>
  );
}
