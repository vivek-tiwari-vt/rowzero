import { ArrowDown, ArrowUp } from "lucide-react";
import { Chip } from "@/components/ui/Chip";
import type { FigureTileData } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { changeWord, printsAsZero } from "@/lib/layout/figures";

/** A chip with an arrow, a word and the amount. Its colour says whether the change is welcome, not whether it went up. */
export function FigureChange({ change }: { change: NonNullable<FigureTileData["change"]> }) {
  const { value, good, against } = change;
  const format = change.format === "usd_change" ? "usd" : change.format;
  const size = formatAs(format, Math.abs(value));
  const isFlat = printsAsZero(size);
  const tone = isFlat || good === "none" ? "muted" : value > 0 === (good === "up") ? "safe" : "critical";
  return (
    <p className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-dense text-muted">
      {/* The grey chip has a fill too, so its left edge lines up with the figure. */}
      <Chip tone={tone} icon={isFlat ? undefined : value > 0 ? ArrowUp : ArrowDown} className={tone === "muted" ? "bg-subtle text-secondary" : undefined}>
        {changeWord(value, size)}
      </Chip>
      {against}
    </p>
  );
}
