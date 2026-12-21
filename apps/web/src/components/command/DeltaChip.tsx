import { usdDelta } from "@/lib/format";
import { cssVar, divInk, divStep, divToken } from "@/lib/palette";

/** Net ΔEV on a diverging step: loss, neutral or gain, shaded by its share of the largest magnitude among `scale` rows. */
export function DeltaChip({ value, maxAbs, scope }: { value: number; maxAbs: number; scope: string }) {
  const step = divStep(value, maxAbs) ?? 0;
  return (
    <span
      title={`Net ΔEV ${usdDelta(value)}; shade relative to ${scope}`}
      className="num inline-flex h-pill shrink-0 items-center rounded-md px-2 text-dense font-semibold"
      style={{ background: cssVar(divToken(step)), color: cssVar(divInk(step)) }}
    >
      {usdDelta(value)}
    </span>
  );
}
