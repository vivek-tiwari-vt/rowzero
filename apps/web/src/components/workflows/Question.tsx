"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Note } from "@/components/ui/Note";
import type { Question as Asked } from "@/lib/workflows/facts";

interface Props {
  job: string;
  question: Asked;
  onAnswer: (go: boolean) => void;
  isPrimary: boolean;
  pending: boolean;
  /** Why this person may not say yes; null when they may. */
  why: string | null;
  /** Why yes cannot be said right now, though no can. */
  yesWhy: string | null;
  error: string | null;
}

/** What a run that needs a person asks, with everything needed to answer it. */
export function Question({ job, question, onAnswer, isPrimary, pending, why, yesWhy, error }: Props) {
  // The spinner goes to the button that was pressed.
  const [yes, setYes] = useState(true);
  const answer = (go: boolean) => {
    setYes(go);
    onAnswer(go);
  };
  return (
    <Note tone="warn" title={`${job} waits for you`} role="status">
      <div className="flex flex-col gap-3">
        <p className="text-title font-semibold">{question.title}</p>
        <ul className="flex max-w-prose flex-col gap-1">
          {question.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={isPrimary ? "primary" : "quiet"} pending={pending && yes} disabled={(why ?? yesWhy) !== null || (pending && !yes)} onClick={() => answer(true)}>
            {question.yes}
          </Button>
          <Button variant="ghost" pending={pending && !yes} disabled={why !== null || (pending && yes)} onClick={() => answer(false)}>
            Not now
          </Button>
        </div>
        <p className="text-dense text-secondary">{why ?? yesWhy ?? "Not now ends this run without doing what it asks."}</p>
        {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
      </div>
    </Note>
  );
}
