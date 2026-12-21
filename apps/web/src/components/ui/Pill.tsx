import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { StatusDot, type DotState } from "./StatusDot";

export type Tone = "neutral" | "warn" | "critical" | "safe";

const TONE: Record<Tone, string> = {
  neutral: "bg-subtle text-secondary",
  warn: "bg-warn-bg text-warn",
  critical: "bg-critical-bg text-critical",
  safe: "bg-safe-bg text-safe",
};

interface Props extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  dot?: DotState;
}

/** A state with a word in it. Not a wrapper for things that are not states. */
export function Pill({ tone = "neutral", dot, className, children, ...rest }: Props) {
  return (
    <span className={cn("inline-flex h-pill items-center gap-1 rounded-md px-2 text-dense font-medium", TONE[tone], className)} {...rest}>
      {dot ? <StatusDot state={dot} /> : null}
      {children}
    </span>
  );
}
