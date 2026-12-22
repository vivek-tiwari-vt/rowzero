import { edgeOf, type ColorKey, type LegendItem } from "@/lib/charts";
import { cssVar } from "@/lib/palette";

/** `band` is the soft fill behind a line. */
export type SwatchMark = NonNullable<LegendItem["mark"]> | "band";

/** The mark wears the colour, the words never do. */
export function Swatch({ color, mark = "dot" }: { color: ColorKey; mark?: SwatchMark }) {
  if (mark === "dot") return <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: cssVar(color) }} />;
  if (mark === "band") return <span aria-hidden className="h-2 w-4 shrink-0 rounded-sm opacity-30" style={{ background: cssVar(color) }} />;
  return (
    <svg width={16} height={2} aria-hidden className="shrink-0">
      <line x2={16} y1={1} y2={1} stroke={edgeOf(color)} strokeWidth={2} strokeDasharray={mark === "dashed" ? "5 5" : undefined} />
    </svg>
  );
}
