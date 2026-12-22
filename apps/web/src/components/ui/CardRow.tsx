import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const COLUMNS = { 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-2 lg:grid-cols-4" } as const;

/** Cards side by side that end on the same line: the grid stretches each to the tallest. */
export function CardRow({ columns = 2, children }: { columns?: keyof typeof COLUMNS; children: ReactNode }) {
  return <div className={cn("grid grid-cols-1 gap-4", COLUMNS[columns])}>{children}</div>;
}
