"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import type { DataVersion } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { integer } from "@/lib/format";
import { columnName, problemOf, valueText, type IndustryWords } from "@/lib/labels";
import { exampleValues } from "@/lib/models/data";
import { actionName, checkName } from "@/lib/models/words";

interface Props {
  finding: DataVersion["findings"][number];
  words: IndustryWords;
  classes: readonly string[];
  /** The column a model learned to guess from this version; null when it learned the problems. */
  column: string | null;
}

/** One check: what it found and did, and on a click the examples. */
export function CleanedFinding({ finding, words, classes, column }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const answer = (key: string) => (classes.includes(key) ? problemOf(words, key).name : column ? valueText(words, column, key) : key);
  const value = ([name, held]: [string, unknown]) => `${columnName(words, name)} ${valueText(words, name, held)}`;
  return (
    <li className="border-t py-2 first:border-t-0">
      <button type="button" className="hit flex min-h-control w-full items-center gap-2 rounded-sm text-left text-base" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon as={ChevronRight} className={cn("transition-transform", open && "rotate-90")} />
        <span className="min-w-0 break-words">
          <span className="font-medium">{checkName(finding.check)}</span>: <span className="num">{integer(finding.rows)}</span>. {actionName(finding.action)}.
        </span>
      </button>
      <Disclosure open={open} id={id}>
        <ul className="flex flex-col gap-3 pt-2 text-dense text-secondary">
          {finding.examples.map((example, index) => {
            const { shown, more } = exampleValues(example);
            const flagged = shown[0]?.[0] === example.column ? shown[0] : null;
            return (
              <li key={index} className="break-words">
                {flagged ? <p className="font-medium text-primary">Look at: {value(flagged)}</p> : null}
                {example.answer ? <p>Answer given: {answer(example.answer)}</p> : null}
                {example.suggestion ? <p>It looks more like: {answer(example.suggestion)}</p> : null}
                <p>
                  {shown.slice(flagged ? 1 : 0).map(value).join(", ")}
                  {more ? `, and ${integer(more)} more` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </Disclosure>
    </li>
  );
}
