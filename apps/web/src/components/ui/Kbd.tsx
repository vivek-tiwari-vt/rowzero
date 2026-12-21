import type { ReactNode } from "react";

/** A key cap, for shortcut hints such as `Enter` next to a button label. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm border px-1 font-mono text-micro text-secondary">{children}</kbd>;
}
