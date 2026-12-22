import type { FigureTileData } from "@/lib/charts";
import { cn } from "@/lib/cn";
import { formatAs } from "@/lib/format";

export function FigureChange({ change }: { change: NonNullable<FigureTileData["change"]> }) {
  const { value, good, against } = change;
  const size = formatAs(change.format === "usd_change" ? "usd" : change.format, Math.abs(value));
  const tone = good === "none" || value === 0 ? "text-secondary" : value > 0 === (good === "up") ? "text-safe" : "text-critical";
  const word = value > 0 ? `Up +${size}` : value < 0 ? `Down −${size}` : "No change";
  return (
    <p className="num text-dense text-muted">
      <span className={cn("font-medium", tone)}>{word}</span> {against}
    </p>
  );
}
