"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { cn } from "@/lib/cn";
import { shownAnswers } from "@/lib/own-ai/words";

/** The answers a sorting AI chooses from. The one it just gave lights up, also when it is past the first eight. */
export function Answers({ answers, given }: { answers: readonly string[]; given: string | null }) {
  const [isAll, setAll] = useState(false);
  const [list, focusSoon] = useFocusSoon<HTMLUListElement>();
  const shown = isAll ? answers : shownAnswers(answers, given);
  const more = answers.length - shown.length;
  return (
    <ul ref={list} tabIndex={-1} aria-label="The answers it chooses from" className="flex flex-wrap items-center gap-2">
      {shown.map((answer) => (
        <li key={answer} aria-current={answer === given || undefined} className={cn("min-w-0 break-words rounded-md px-2 text-dense", answer === given ? "bg-accent text-accent-contrast" : "bg-subtle text-secondary")}>
          {answer}
        </li>
      ))}
      {more > 0 ? (
        <li>
          <Button
            onClick={() => {
              focusSoon();
              setAll(true);
            }}
          >and {more} more</Button>
        </li>
      ) : null}
    </ul>
  );
}
