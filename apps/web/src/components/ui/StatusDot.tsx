import { cn } from "@/lib/cn";

export type DotState = "hollow" | "warn" | "critical" | "safe" | "nvidia" | "nvidia-ring" | "nebius";

const FILL: Record<DotState, string> = {
  hollow: "border border-muted bg-transparent",
  warn: "bg-warn",
  critical: "bg-critical ring-critical",
  safe: "bg-safe",
  nvidia: "bg-nvidia",
  "nvidia-ring": "dot-ringed bg-nvidia",
  nebius: "bg-nebius",
};

/** A 6 px dot. Always sits beside a word; the dot alone never carries the meaning. */
export function StatusDot({ state, className }: { state: DotState; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-dot shrink-0 rounded-full", FILL[state], className)} />;
}
