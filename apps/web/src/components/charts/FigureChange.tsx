import type { FigureTileData } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";
import { changeWord } from "@/lib/layout/figures";

export function FigureChange({ change }: { change: NonNullable<FigureTileData["change"]> }) {
  const { value, good, against } = change;
  const size = formatAs(change.format === "usd_change" ? "usd" : change.format, Math.abs(value));
  const tone = good === "none" || value === 0 ? "text-secondary" : value > 0 === (good === "up") ? "text-safe" : "text-critical";
  return (
    <p className="num text-dense text-muted">
      <span className={cn("font-medium", tone)}>{changeWord(value, size)}</span> {against}
    </p>
  );
}
