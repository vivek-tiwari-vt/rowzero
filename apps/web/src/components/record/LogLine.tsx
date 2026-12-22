import { motion } from "motion/react";
import { memo } from "react";
import { Button } from "@/components/ui/Button";
import { StatusDot } from "@/components/ui/StatusDot";
import type { RunRef } from "@/hooks/useRecord";
import type { Notice } from "@/lib/activity";
import type { ActivityLine } from "@/lib/api/types";
import { LIST_ITEM } from "@/lib/motion";
import { dayTime } from "@/lib/when";

const DOT = { warn: "warn", critical: "critical", safe: "safe", muted: "hollow" } as const;

interface Props {
  line: ActivityLine;
  notice: Notice;
  business: string;
  isFresh: boolean;
  onPick: (pick: RunRef) => void;
}

export const LogLine = memo(function LogLine({ line, notice, business, isFresh, onPick }: Props) {
  return (
    <motion.li {...LIST_ITEM} data-fresh={isFresh} className="flex items-center gap-3 border-b py-2 text-dense last:border-b-0">
      <StatusDot state={DOT[notice.tone]} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-primary">{notice.text}</span>
        <span className="break-words text-micro text-muted">
          {dayTime(notice.at)}
          {business ? `, ${business}` : ""}
        </span>
      </div>
      {line.decision_id || line.trace_id ? (
        <Button aria-label={`Steps: ${notice.text}, ${dayTime(notice.at)}`} onClick={() => onPick(line.decision_id ? { decisionId: line.decision_id } : { traceId: line.trace_id })}>
          Steps
        </Button>
      ) : null}
    </motion.li>
  );
});
