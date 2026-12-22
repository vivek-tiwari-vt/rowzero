"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { OwnAiOut } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { parsePasted } from "@/lib/own-ai/examples";

const MOST = 500;

interface Props {
  own: OwnAiOut;
  actions: OwnActions;
  words: IndustryWords;
  isPrimary: boolean;
  why: string | null;
}

/** Type or paste examples, or take them from the business's own orders. */
export function AddExamples({ own, actions, words, isPrimary, why }: Props) {
  const [text, setText] = useState("");
  const { rows, bad, long } = parsePasted(text);
  const [added, setAdded] = useState(0);
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  const { add, gather } = actions;
  const sample = own.answers[0] ?? "Thank you, we will look into it.";
  const problem = bad.length
    ? `Line ${bad.slice(0, 5).join(", ")}: put a tab or a | between the text and its answer.`
    : long.length
      ? `Line ${long.slice(0, 5).join(", ")} is longer than 4,000 characters.`
    : rows.length > MOST
      ? `At most ${MOST} at a time.`
      : new Blob([JSON.stringify({ rows })]).size > 1024 * 1024
        ? "Together these are more than 1 MB: add them in parts."
      : null;
  return (
    <div ref={box} className="flex max-w-prose flex-col items-start gap-2">
      <label className="flex w-full flex-col gap-1 text-base font-medium">
        Type or paste examples, one a line: the text, then |, then the right answer
        <Textarea rows={5} value={text} placeholder={`Why was I charged twice? | ${sample}`} onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={isPrimary ? "primary" : "quiet"}
          pending={add.pending}
          disabled={why !== null || problem !== null || !rows.length}
          onClick={() =>
            void add.run(rows).then((page) => {
              if (!page) return;
              setText("");
              setAdded(rows.length);
              // The button goes off with the box empty, so the focus goes to what happened.
              focusSoon("[role=status]");
            })
          }
        >
          {rows.length ? `Add ${rows.length} ${rows.length === 1 ? "example" : "examples"}` : "Add examples"}
        </Button>
        {own.kind === "sort" ? (
          <Button variant="ghost" pending={gather.pending} disabled={why !== null} onClick={() => void gather.run({ source: "orders", rows: 300 })}>
            Use past {words.noun.many}
          </Button>
        ) : null}
      </div>
      <p className="text-dense text-secondary" role="status" tabIndex={-1}>
        {added && !text ? `${added} ${added === 1 ? "example" : "examples"} added.` : null}
      </p>
      {why ?? problem ? <p className="text-dense text-secondary">{why ?? problem}</p> : null}
      {add.error ? <p role="alert" className="text-dense text-critical">{add.error.detail}</p> : null}
      {gather.error ? <p role="alert" className="text-dense text-critical">{gather.error.detail}</p> : null}
    </div>
  );
}
