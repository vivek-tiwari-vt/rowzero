import type { ReactNode } from "react";

/** One sentence and, at most, one action. Left-aligned; no icon. */
export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="max-w-prose text-base text-secondary">{message}</p>
      {action}
    </div>
  );
}
