"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { LoadError } from "@/components/ui/LoadError";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useExamples, type OwnActions } from "@/hooks/useOwnAi";
import type { OwnAiOut } from "@/lib/api/types";
import { FOUND, PARTS } from "@/lib/own-ai/words";

interface Props {
  own: OwnAiOut;
  actions: OwnActions;
  isLocked: boolean;
  canChange: boolean;
  why: string | null;
}

export function ExampleList({ own, actions, isLocked, canChange, why }: Props) {
  const [limit, setLimit] = useState(8);
  const [removing, setRemoving] = useState<readonly string[]>([]);
  const [list, focusSoon] = useFocusSoon<HTMLDivElement>();
  const { page, error, reload } = useExamples(own.id, limit, `${own.examples} ${JSON.stringify([own.by_part, own.by_check])}`);
  const { change, drop } = actions;
  if (!page) return error ? <LoadError error={error} onRetry={reload} /> : <Skeleton className="h-band" />;
  const answers = own.answers.map((answer) => ({ value: answer, label: answer }));
  const failed = change.error ?? drop.error;
  // One press is enough: a second would be answered "nothing has that id".
  const remove = (id: string) => {
    if (removing.includes(id)) return;
    setRemoving((ids) => [...ids, id]);
    focusSoon();
    void drop.run(id).then((done) => done || setRemoving((ids) => ids.filter((one) => one !== id)));
  };
  return (
    <div ref={list} tabIndex={-1} className="flex flex-col items-start gap-2">
      {canChange && isLocked ? <p className="text-dense text-secondary">A training is not finished, so examples it is using cannot change.</p> : null}
      <ul className="flex w-full flex-col">
        {page.rows.map((row) => {
          const isOff = why !== null || (isLocked && row.part !== null);
          return (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 border-b py-2 last:border-b-0">
              <div className="min-w-0 flex-1 basis-full sm:basis-1/2 break-words">
                <p className="line-clamp-2 text-base" title={row.question}>
                  {row.question}
                </p>
                <p className="line-clamp-2 text-dense font-medium" title={row.answer ?? undefined}>
                  {row.answer ?? "No answer"}
                </p>
                <p className="text-dense text-secondary">
                  {[row.part ? PARTS[row.part] : null, row.state === "removed" ? "Removed" : null, ...row.found.map((check) => FOUND[check])].filter(Boolean).join(", ")}
                </p>
              </div>
              {canChange ? (
                <div className="flex items-center gap-2">
                  {own.kind === "sort" && row.state === "flagged" ? (
                    <Select
                      label={`Right answer for: ${row.question.slice(0, 60)}`}
                      options={[{ value: "", label: "Change the answer" }, ...answers]}
                      value=""
                      disabled={isOff}
                      onChange={(answer) => {
                        if (!answer) return;
                        focusSoon(); // the row is no longer flagged, so this goes
                        void change.run(row.id, { answer }).then(reload);
                      }}
                    />
                  ) : null}
                  <Button variant="danger" pending={removing.includes(row.id)} disabled={isOff} aria-label={`Remove the example: ${row.question.slice(0, 60)}`} onClick={() => remove(row.id)}>
                    Remove
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {page.total > page.rows.length ? (
        limit < 200 ? (
          <Button variant="quiet" onClick={() => {
              // The button goes once all are shown, or at the most that can be.
              if (limit + 40 >= Math.min(200, page.total)) focusSoon();
              setLimit(Math.min(200, limit + 40));
            }}
          >
            Show more of the {page.total}
          </Button>
        ) : (
          <p className="text-dense text-secondary">The first 200 of {page.total} are shown.</p>
        )
      ) : null}
      {failed ? <p role="alert" className="text-dense text-critical">{failed.detail}</p> : null}
    </div>
  );
}
