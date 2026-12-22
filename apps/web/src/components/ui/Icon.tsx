import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** Lucide glyph at the house size: 16 px, stroke 1.5 (1.75 beside medium words, set in globals.css), `currentColor`. */
export function Icon({ as: Glyph, className }: { as: LucideIcon; className?: string }) {
  return <Glyph size={16} strokeWidth={1.5} aria-hidden className={cn("shrink-0", className)} />;
}
