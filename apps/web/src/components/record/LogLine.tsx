import { motion } from "motion/react";
import Link from "next/link";
import { memo } from "react";
import { StatusDot } from "@/components/ui/StatusDot";
import type { RunRef } from "@/hooks/useRecord";
import type { Notice } from "@/lib/activity";
import type { ActivityLine } from "@/lib/api/types";
import { LIST_ITEM } from "@/lib/motion";
import { withBusiness } from "@/lib/pages";
import { dayTime } from "@/lib/when";

const DOT = { warn: "warn", critical: "critical", safe: "safe", muted: "hollow" } as const;

const ROW = "flex w-full items-center gap-3 rounded-sm py-2 text-left";

interface Props {
  line: ActivityLine;
  notice: Notice;
  business: string;
  isFresh: boolean;
  onPick: (pick: RunRef) => void;
}

/** One line: a whole job opens its run, anything with stored steps opens them, wherever it is clicked. */
export const LogLine = memo(function LogLine({ line, notice, business, isFresh, onPick }: Props) {
  const body = (
    <>
      <StatusDot state={DOT[notice.tone]} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-primary">
          {notice.order && !notice.text.includes(notice.order) ? (
            <>
              <span className="mr-1 font-medium">{notice.order}</span>{" "}
            </>
          ) : null}
          {notice.text}
        </span>
        <span className="break-words text-micro text-muted">
          {dayTime(notice.at)}
          {business ? `, ${business}` : ""}
        </span>
      </span>
    </>
  );
  const isJob = /^workflow_(started|finished|failed|needs_you)$/.test(line.kind);
  return (
    <motion.li {...LIST_ITEM} data-fresh={isFresh} className="border-b text-dense last:border-b-0">
      {isJob ? (
        <Link href={notice.slug ? withBusiness(notice.page, notice.slug) : notice.page} className={`${ROW} hover:bg-subtle`}>
          {body}
        </Link>
      ) : line.decision_id || line.trace_id ? (
        <button
          type="button"
          title={line.external_row_id ?? undefined}
          onClick={() => onPick(line.decision_id ? { decisionId: line.decision_id } : { traceId: line.trace_id })}
          className={`${ROW} hover:bg-subtle`}
        >
          {body}
        </button>
      ) : (
        <div className={ROW}>{body}</div>
      )}
    </motion.li>
  );
});
