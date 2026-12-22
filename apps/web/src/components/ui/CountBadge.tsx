import { cn } from "@/lib/cn";

/** How many things wait for you. Amber, like the button that deals with them; nothing when nothing waits. */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span aria-hidden className={cn("num inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-action px-1 text-micro font-semibold text-action-contrast", className)}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
