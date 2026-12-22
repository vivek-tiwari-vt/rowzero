"use client";

import { useId, useState } from "react";
import type { ForensicBrief } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { cn } from "@/lib/cn";
import { citedNumbers, pieces } from "@/lib/report/numbers";
import { modelName, questionOf } from "@/lib/report/words";
import { Source } from "./Source";

const WITHHELD = "The written text was held back, because it used a number that nothing supports.";

/** The report's sentences. Each number a query gave is underlined, and opens that query below the text. */
export function Written({ brief, own, words }: { brief: ForensicBrief; own: readonly number[]; words: IndustryWords }) {
  /** `at` is the pressed number's place: two numbers may come from one query. */
  const [open, setOpen] = useState<{ at: string; source: number; number: string } | null>(null);
  const id = useId();
  const metrics = brief.verified_metrics;
  const shown = open ? metrics[open.source] : undefined;
  const { headline, root_cause_synthesis: cause, recommended_policy_refinement: rule, visual_evidence_note: picture } = brief;
  const hasPlain = [headline, cause, rule ?? "", picture ?? ""].some(
    (text) => !brief.narrative_withheld && citedNumbers(text).length > pieces(text, metrics, own).filter((piece) => piece.source !== null).length,
  );

  const number = (text: string, source: number, at: string) => (
    <button
      key={at}
      type="button"
      aria-expanded={open?.at === at}
      aria-controls={id}
      // Pointing says what it is; opening on a press keeps the page from jumping under the pointer.
      title={`${questionOf(words, metrics[source]!.label)}. Press to see where it comes from.`}
      onClick={() => setOpen(open?.at === at ? null : { at, source, number: text })}
      className={cn("hit num underline underline-offset-4", open?.at === at && "bg-accent-soft")}
    >
      {text}
    </button>
  );
  const numbered = (text: string, part: string) =>
    pieces(text, metrics, own).map((piece) => (piece.source === null ? piece.text : number(piece.text, piece.source, `${part}:${piece.at}`)));

  return (
    <div className="flex flex-col gap-2">
      {picture ? <p className="break-words text-base text-secondary">In the picture: {numbered(picture, "picture")}</p> : null}
      {brief.evidence_image ? <p className="text-dense text-muted">Read by {modelName(brief.model)} on Nebius.</p> : null}
      {brief.narrative_withheld ? (
        <>
          <p className="text-base text-primary">{WITHHELD}</p>
          {metrics.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {metrics.map((metric, at) => (
                <li key={at} className="flex justify-between gap-2 text-base">
                  <span className="min-w-0 break-words text-secondary">{questionOf(words, metric.label)}</span>
                  {number(metric.formatted_value, at, `list:${at}`)}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <>
          <h4 className="text-balance break-words text-base font-semibold text-primary">{numbered(headline, "headline")}</h4>
          <p className="break-words text-base text-primary">{numbered(cause, "cause")}</p>
          {rule ? <p className="break-words text-base text-secondary">A rule change to think about: {numbered(rule, "rule")}</p> : null}
        </>
      )}
      {hasPlain ? (
        <p className="text-dense text-muted">An underlined number opens the query behind it. The others come from this {words.noun.one} or your rules.</p>
      ) : null}
      <div id={id} aria-live="polite">
        {open && shown ? <Source key={open.at} metric={shown} number={open.number} words={words} /> : null}
      </div>
    </div>
  );
}
