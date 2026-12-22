"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";

interface Props {
  label: string;
  action: string;
  placeholder: string;
  /** Why nothing can be written now, or null. */
  why: string | null;
  pending?: boolean;
  onAsk: (question: string) => void;
}

/** A question in words; the screen is written for it. */
export function AskBox({ label, action, placeholder, why, pending = false, onAsk }: Props) {
  const [question, setQuestion] = useState("");
  const ready = question.trim().length >= 3 && why === null;
  return (
    <form
      className="flex max-w-prose flex-col items-start gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onAsk(question.trim());
      }}
    >
      <label className="flex w-full flex-col gap-1 text-base font-medium text-primary">
        {label}
        <Textarea rows={2} maxLength={300} placeholder={placeholder} value={question} disabled={why !== null} onChange={(event) => setQuestion(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={why === null ? "primary" : "quiet"} disabled={!ready} pending={pending}>
          {action}
        </Button>
        {why ? <p className="text-dense text-secondary">{why}</p> : null}
      </div>
    </form>
  );
}
