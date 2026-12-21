import { cssVar, divToken, rampToken, type DivStep, type RampStep } from "@/lib/palette";

const SEQUENTIAL: readonly RampStep[] = [1, 2, 3, 4, 5, 6, 7];
const DIVERGING: readonly DivStep[] = [-3, -2, -1, 0, 1, 2, 3];

interface Props {
  ramp: "heat" | "cool" | "div";
  /** The domain ends as figures, already formatted. */
  low: string;
  high: string;
  /** A label under the middle step of a diverging ramp, such as `$0`. */
  mid?: string;
  /** One line for a tile header: the low figure, a compact strip, the high figure. */
  inline?: boolean;
}

/** The 7 steps a ramp stands for, with the domain ends printed under the strip. */
export function HeatLegend({ ramp, low, high, mid, inline = false }: Props) {
  const tokens = ramp === "div" ? DIVERGING.map(divToken) : SEQUENTIAL.map((step) => rampToken(ramp, step));
  if (inline) {
    return (
      <span className="num flex items-center gap-1 text-micro text-muted">
        <span>{low}</span>
        <span aria-hidden className="flex gap-px">
          {tokens.map((token) => (
            <span key={token} className="h-2 w-1 rounded-sm" style={{ background: cssVar(token) }} />
          ))}
        </span>
        <span>{high}</span>
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div aria-hidden className="flex gap-0.5">
        {tokens.map((token) => (
          <span key={token} className="h-2 flex-1 rounded-sm" style={{ background: cssVar(token) }} />
        ))}
      </div>
      <div className="num flex justify-between text-micro text-muted">
        <span>{low}</span>
        {mid ? <span>{mid}</span> : null}
        <span>{high}</span>
      </div>
    </div>
  );
}
