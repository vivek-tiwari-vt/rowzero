import type { Tip } from "@/lib/chartData";
import { cssVar } from "@/lib/palette";
import type { TipState } from "./useHoverTip";

/** The card itself: also what a Recharts tooltip renders. */
export function TipCard({ tip }: { tip: Tip }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 whitespace-nowrap rounded-lg bg-elevated p-2 shadow-float">
      <p className="text-dense font-medium text-primary">{tip.title}</p>
      {tip.rows.map((row) => (
        <p key={row.label} className="flex items-center justify-between gap-4 text-dense">
          <span className="flex items-center gap-2 text-secondary">
            {row.token ? <span className="size-2 shrink-0 rounded-full" style={{ background: cssVar(row.token) }} /> : null}
            {row.label}
          </span>
          <span className="num text-primary">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

/** Follows the pointer inside a `relative` chart box and flips to the left of it past the middle. */
export function ChartTooltip({ state }: { state: TipState | null }) {
  if (!state) return null;
  const flip = state.x > state.width / 2;
  return (
    <div className="pointer-events-none absolute z-50" style={{ left: state.x, top: state.y, transform: `translate(${flip ? "calc(-100% - 12px)" : "12px"}, 12px)` }}>
      <TipCard tip={state.tip} />
    </div>
  );
}
