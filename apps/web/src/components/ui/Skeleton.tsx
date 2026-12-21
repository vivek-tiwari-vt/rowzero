import { cn } from "@/lib/cn";

/** A flat block of the final size. Give it the size of what it stands in for. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("h-4 w-full rounded-sm bg-subtle", className)} />;
}
