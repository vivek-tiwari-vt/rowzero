import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "./Pill";

const TONE: Record<Tone, string> = {
  neutral: "text-primary",
  warn: "text-warn",
  critical: "text-critical",
  safe: "text-safe",
};

/** Leaves by itself: a CSS animation holds it for 4 s and fades it, then `onDone` removes it. No timer. */
export function Toast({ tone = "neutral", children, onDone }: { tone?: Tone; children: ReactNode; onDone: () => void }) {
  return (
    <div role="status" onAnimationEnd={onDone} className={cn("toast-life rounded-lg bg-elevated px-3 py-2 text-base shadow-float", TONE[tone])}>
      {children}
    </div>
  );
}
