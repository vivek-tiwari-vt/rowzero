import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Pill } from "./Pill";

export function KeyValueList({ children, className }: { children: ReactNode; className?: string }) {
  // One shared grid: the key column is as wide as the longest key (at most 55%), so keys never break.
  return (
    <dl className={cn("grid gap-x-4 gap-y-1", className)} style={{ gridTemplateColumns: "fit-content(55%) minmax(0, 1fr)" }}>
      {children}
    </dl>
  );
}

interface Props {
  /** The machine name of the field: shown in mono. */
  name: string;
  masked?: boolean;
  children: ReactNode;
}

export function KeyValue({ name, masked = false, children }: Props) {
  return (
    <div className="contents">
      <dt className="whitespace-nowrap font-mono text-dense text-secondary">{name}</dt>
      <dd className="flex min-w-0 items-baseline gap-2 break-words text-base text-primary">
        <span className="min-w-0">{children}</span>
        {masked ? <Pill className="shrink-0">masked</Pill> : null}
      </dd>
    </div>
  );
}
