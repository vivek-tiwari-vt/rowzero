import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** One chart or one repeated thing. Never a card in a card. A foot that must sit at the bottom takes `mt-auto`. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("flex min-w-0 flex-col gap-4 rounded-lg border bg-panel p-card shadow-tile", className)}>{children}</div>;
}
