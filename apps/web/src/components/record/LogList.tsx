import { AnimatePresence } from "motion/react";
import { memo } from "react";
import type { RunRef } from "@/hooks/useRecord";
import type { Notice } from "@/lib/activity";
import type { ActivityLine } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { LogLine } from "./LogLine";

interface Props {
  lines: readonly { line: ActivityLine; notice: Notice; business: string }[];
  /** Which list this is. Lines of another choice or search do not slide into the old ones. */
  listKey: string;
  fresh: readonly string[];
  isStale: boolean;
  onPick: (pick: RunRef) => void;
}

/** Memoised apart from its filters: every live order redraws those, and the lines only change when they are reloaded. */
export const LogList = memo(function LogList({ lines, listKey, fresh, isStale, onPick }: Props) {
  return (
    <ul className={cn("flex flex-col", isStale && "opacity-50")} aria-busy={isStale || undefined}>
      <AnimatePresence key={listKey} initial={false}>
        {lines.map(({ line, notice, business }) => (
          <LogLine key={line.id} line={line} notice={notice} business={business} isFresh={fresh.includes(line.id)} onPick={onPick} />
        ))}
      </AnimatePresence>
    </ul>
  );
});
