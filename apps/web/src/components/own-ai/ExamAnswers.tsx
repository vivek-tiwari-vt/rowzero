"use client";

import { Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useOnChange } from "@/hooks/useOnChange";
import { useExamAnswers } from "@/hooks/useOwnAi";
import type { OwnAiOut } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { answerWords, canCompare, EXAM_FIRST, EXAM_PAGE, examAnswersFinding, isChanged, VOTE_WORDS } from "@/lib/own-ai/exam";

const VIEWS = [
  { value: "changed", label: "Changed" },
  { value: "all", label: "All" },
];

const TITLE = "The exam";
const LINE = "The exam, question by question.";

/** One answer with its name (seen on a phone, where no column head stands above it) and whether it is right. */
function Said({ name, text, isRight }: { name: string; text: string | null; isRight?: boolean | null }) {
  return (
    <div className="min-w-0 break-words">
      <p className="text-micro text-muted lg:sr-only">{name}</p>
      <p className={cn("text-dense", text === null && "text-muted")}>{answerWords(text, isRight)}</p>
      {typeof isRight !== "boolean" ? null : (
        <p className={cn("flex items-center gap-1 text-micro font-medium", isRight ? "text-safe" : "text-critical")}>
          <Icon as={isRight ? Check : X} />
          {isRight ? "Right" : "Wrong"}
        </p>
      )}
    </div>
  );
}

/** The exam question by question: a few rows drawn, the finding over all of them. */
export function ExamAnswers({ ownId, modelId, total, kind }: { ownId: string; modelId: string; total: number; kind: OwnAiOut["kind"] }) {
  const [drawn, setDrawn] = useState(EXAM_FIRST);
  const [view, setView] = useState("changed");
  const { rows, error, reload } = useExamAnswers(ownId, modelId);
  // With no answer from before training there is nothing to filter by.
  const canFilter = rows !== null && canCompare(rows);
  const columns = canFilter ? "lg:grid lg:grid-cols-4 lg:gap-x-4" : "lg:grid lg:grid-cols-3 lg:gap-x-4";
  const isFiltered = canFilter && view === "changed";
  const shown = rows === null ? [] : isFiltered ? rows.filter(isChanged) : rows;
  const hasMore = shown.length > drawn;
  // The last page takes the button away: focus that was on it goes to the list.
  const list = useRef<HTMLUListElement>(null);
  useOnChange(hasMore, () => {
    if (!hasMore && document.activeElement === document.body) list.current?.focus({ preventScroll: true });
  });
  if (error && !rows)
    return (
      <Section title={TITLE} line={LINE}>
        <LoadError error={error} onRetry={reload} />
      </Section>
    );
  // As many rows as are coming, so what stands below does not jump far.
  if (!rows)
    return (
      <Section title={TITLE} line={LINE}>
        <div aria-busy className="flex flex-col gap-3">
          <span className="sr-only">Loading the exam answers</span>
          {Array.from({ length: Math.min(EXAM_FIRST, total) }, (_, index) => (
            <div key={index} className="flex flex-col gap-1 border-b py-3">
              <Skeleton />
              <Skeleton />
            </div>
          ))}
        </div>
      </Section>
    );
  const answerName = kind === "sort" ? "Right answer" : "Kept answer";
  return (
    <Section title={examAnswersFinding(rows)} line={canFilter ? `${LINE} The ones training changed come first.` : LINE} actions={canFilter ? <SegmentedControl label="Which answers" options={VIEWS} value={view} onChange={setView} /> : null}>
      <div className="flex flex-col items-start gap-3">
        {shown.length ? (
          <div className="w-full">
            <p aria-hidden className={cn("hidden border-b py-2 text-micro font-medium text-muted", columns)}>
              <span>Question</span>
              <span>{answerName}</span>
              {canFilter ? <span>Before training</span> : null}
              <span>After training</span>
            </p>
            <ul ref={list} tabIndex={-1} aria-label="Exam answers" className="flex flex-col gap-3 lg:gap-0">
              {shown.slice(0, drawn).map((row, index) => (
                <li key={index} className="lg:border-b lg:last:border-b-0">
                  <Card className={cn("gap-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:py-3 lg:shadow-none", columns)}>
                    <Said name="Question" text={row.question} />
                    <Said name={answerName} text={row.right_answer} />
                    {canFilter ? <Said name="Before training" text={row.before} isRight={row.is_right_before} /> : null}
                    <Said name="After training" text={row.after} isRight={row.is_right_after} />
                    {row.vote ? <p className={cn("text-dense text-secondary lg:col-start-2", canFilter ? "lg:col-span-3" : "lg:col-span-2")}>{VOTE_WORDS[row.vote]}</p> : null}
                  </Card>
                </li>
              ))}
            </ul>
          </div>
        ) : rows.length ? (
          <p className="text-base text-secondary">No answer changed. Choose All to read them.</p>
        ) : null}
        {hasMore ? (
          <Button variant="quiet" onClick={() => setDrawn(drawn + EXAM_PAGE)}>
            Show {Math.min(EXAM_PAGE, shown.length - drawn)} more
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
