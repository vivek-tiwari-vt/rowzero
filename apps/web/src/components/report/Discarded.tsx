import type { ForensicBrief } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { questionOf, rejectedReason } from "@/lib/report/words";
import { Fold } from "./Fold";

/** Numbers that could not be proved, and why. */
export function Discarded({ brief, words }: { brief: ForensicBrief; words: IndustryWords }) {
  const { rejected_metrics: rejected, ungrounded_numbers: unproved } = brief;
  if (rejected.length + unproved.length === 0) return null;
  return (
    <Fold label="What was thrown away">
      <ul className="flex flex-col gap-2 text-dense">
        {rejected.map((metric, at) => (
          <li key={at} className="break-words">
            <span className="text-primary">
              {questionOf(words, metric.label)}: <span className="num">{metric.formatted_value}</span>
            </span>
            <span className="block text-muted">{rejectedReason(metric.reason)}</span>
          </li>
        ))}
        {unproved.map((token) => (
          <li key={token} className="break-words">
            <span className="num text-primary">{token}</span>
            <span className="block text-muted">The text used it, but no lookup gives it.</span>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
