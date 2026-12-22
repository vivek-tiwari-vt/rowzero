import type { LucideIcon } from "lucide-react";
import { Icon } from "./Icon";

/** Two icons in one place that cross over with a short blur (docs/03 11.5). */
export function IconSwap({ from, to, swapped }: { from: LucideIcon; to: LucideIcon; swapped: boolean }) {
  return (
    <span className="relative inline-flex size-4 shrink-0" aria-hidden>
      <span className="icon-swap absolute inset-0 flex" data-active={!swapped}>
        <Icon as={from} />
      </span>
      <span className="icon-swap absolute inset-0 flex" data-active={swapped}>
        <Icon as={to} />
      </span>
    </span>
  );
}
