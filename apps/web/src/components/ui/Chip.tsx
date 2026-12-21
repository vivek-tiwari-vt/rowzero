import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./Icon";

export type ChipTone = "muted" | "warn" | "critical" | "safe" | "accent";

const TONE: Record<ChipTone, string> = {
  muted: "text-muted",
  warn: "bg-warn-bg text-warn",
  critical: "bg-critical-bg text-critical",
  safe: "bg-safe-bg text-safe",
  accent: "bg-accent-soft text-accent-text",
};

interface Props extends HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone;
  icon?: LucideIcon;
}

/** A status with a word and an icon: never colour alone. The muted tone has no fill. */
export function Chip({ tone = "muted", icon, className, children, ...rest }: Props) {
  return (
    <span className={cn("inline-flex h-pill shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-dense font-medium", TONE[tone], className)} {...rest}>
      {icon ? <Icon as={icon} /> : null}
      {children}
    </span>
  );
}
