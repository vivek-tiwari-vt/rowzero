import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "./Pill";

const TONE: Record<Tone, string> = {
  neutral: "bg-subtle",
  warn: "bg-warn-bg",
  critical: "bg-critical-bg",
  safe: "bg-safe-bg",
};
const TITLE: Record<Tone, string> = {
  neutral: "text-primary",
  warn: "text-warn",
  critical: "text-critical",
  safe: "text-safe",
};

/** A tinted note. The title is the word that carries the meaning; the tint only backs it up. */
export function Note({ tone = "neutral", title, children, role }: { tone?: Tone; title?: string; children?: ReactNode; role?: "alert" | "status" }) {
  return (
    <div role={role} className={cn("flex flex-col gap-1 rounded-md p-3 text-base", TONE[tone])}>
      {title ? <p className={cn("font-medium", TITLE[tone])}>{title}</p> : null}
      {children ? <div className="text-primary">{children}</div> : null}
    </div>
  );
}
