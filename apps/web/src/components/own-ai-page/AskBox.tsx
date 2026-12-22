"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import type { useAiCard } from "@/hooks/useAiCard";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OwnAiCard } from "@/lib/api/types";

type Hook = ReturnType<typeof useAiCard>;

export function AskBox({ card, ask, thumbs }: { card: OwnAiCard; ask: Hook["ask"]; thumbs: Hook["thumbs"] }) {
  const [question, setQuestion] = useState("");
  const [isWrong, setWrong] = useState(false);
  const [right, setRight] = useState("");
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  // An earlier answer is not the answer to the question being asked, or to one that was refused.
  const said = ask.pending || ask.error ? null : ask.data;
  const sure = said?.chances ? Math.max(...Object.values(said.chances)) : null;
  const canAsk = card.awake === "always" || card.awake === "awake";

  const send = async (isGood: boolean) => {
    if (!said) return;
    focusSoon();
    await thumbs.run({ is_good: isGood, question: said.question, answer: said.answer.slice(0, 4000), right_answer: isGood || !right.trim() ? null : right.trim() });
  };

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          // A second press would use up another of the visitor's questions.
          if (ask.pending || !question.trim() || !canAsk) return;
          thumbs.reset();
          setWrong(false);
          setRight("");
          void ask.run(question.trim());
        }}
      >
        <label className="flex w-full flex-col gap-1 text-base font-medium">
          Ask it
          <Textarea rows={3} maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </label>
        <Button type="submit" variant="primary" pending={ask.pending} disabled={!question.trim() || !canAsk}>
          Ask
        </Button>
        {ask.error ? (
          <p className="text-dense text-critical" role="alert">
            {ask.error.detail}
          </p>
        ) : null}
      </form>
      <div ref={box} tabIndex={-1} aria-live="polite" className="flex flex-col items-start gap-3">
        {said ? (
          <>
            <p className="max-w-prose break-words text-dense text-secondary">You asked: {said.question}</p>
            <p className="max-w-prose break-words text-figure font-medium">{said.answer}</p>
            <p className="text-base text-secondary">
              {!said.is_clear ? "It is not sure. Treat this as a guess." : sure !== null ? `It puts this at ${Math.round(sure * 100)} in 100.` : "This way of answering does not say how sure it is."}
            </p>
            {said.chances ? (
              <div className="w-full">
                <BarRows
                  format="chance"
                  max={1}
                  rows={Object.entries(said.chances)
                    .sort(([, a], [, b]) => b - a)
                    .slice(0, 4)
                    .map(([label, value]) => ({ id: label, label, value }))}
                />
              </div>
            ) : null}
            {thumbs.data ? (
              <p className="text-base text-secondary">Thank you. Your thumb was counted.</p>
            ) : (
              <>
                <div className="flex gap-2">
                  <Button variant="quiet" icon={ThumbsUp} pending={thumbs.pending} onClick={() => void send(true)}>
                    Right
                  </Button>
                  <Button variant="quiet" icon={ThumbsDown} aria-expanded={isWrong} onClick={() => setWrong(true)}>
                    Wrong
                  </Button>
                </div>
                {isWrong ? (
                  <div className="flex w-full flex-col items-start gap-2">
                    {card.kind === "sort" ? (
                      <Select label="The right answer" options={[{ value: "", label: "The right answer, if you know it" }, ...card.answers.map((a) => ({ value: a, label: a }))]} value={right} onChange={setRight} />
                    ) : (
                      <Field label="The right answer, if you know it" value={right} maxLength={4000} onChange={(event) => setRight(event.target.value)} />
                    )}
                    <p className="text-dense text-secondary">Your question is kept to learn from, unless this AI is a ready-made one: then only the thumb is counted.</p>
                    <Button variant="quiet" pending={thumbs.pending} onClick={() => void send(false)}>
                      Send the thumb down
                    </Button>
                  </div>
                ) : null}
              </>
            )}
            {thumbs.error ? <p className="text-dense text-critical">{thumbs.error.detail}</p> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
