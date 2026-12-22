import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const COLUMNS = { 2: "md:grid-cols-2", 3: "md:grid-cols-3", "2-3": "grid-cols-[repeat(auto-fill,minmax(max(240px,calc((100%-32px)/3)),1fr))]", 4: "grid-cols-[repeat(auto-fit,minmax(max(160px,calc(50%-8px)),1fr))] xl:grid-cols-4" } as const;

/** Four go two by two, and one by one where a tile would be under 170 px and break a total such as $1,204,300. */
/** Cards side by side that end on the same line: the grid stretches each to the tallest. */
export function CardRow({ columns = 2, children }: { columns?: keyof typeof COLUMNS; children: ReactNode }) {
  return <div className={cn("grid gap-4", columns !== 4 && columns !== "2-3" && "grid-cols-1", COLUMNS[columns])}>{children}</div>;
}
