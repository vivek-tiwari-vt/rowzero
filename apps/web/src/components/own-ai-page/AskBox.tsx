"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { ChanceBar } from "@/components/data/ChanceBar";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import type { useAiCard } from "@/hooks/useAiCard";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import type { OwnAiCard } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { samplesOf } from "@/lib/own-ai/later";

type Hook = ReturnType<typeof useAiCard>;

export function AskBox({ card, ask, thumbs }: { card: OwnAiCard; ask: Hook["ask"]; thumbs: Hook["thumbs"] }) {
  const [question, setQuestion] = useState("");
  const [isWrong, setWrong] = useState(false);
  const [right, setRight] = useState("");
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  // An earlier answer is not the answer to a refused question. While a new one is asked, it only holds the place, unseen.
  const said = ask.error ? null : ask.data;
  const sure = said?.chances ? Math.max(...Object.values(said.chances)) : null;
  const canAsk = card.awake === "always" || card.awake === "awake";

  const send = async (isGood: boolean) => {
    if (!said) return;
    focusSoon();
    await thumbs.run({ is_good: isGood, question: said.question, answer: said.answer.slice(0, 4000), right_answer: isGood || !right.trim() ? null : right.trim() });
  };

  const submit = (text: string) => {
    // A second press would use up another of the visitor's questions.
    if (ask.pending || !text.trim() || !canAsk) return;
    thumbs.reset();
    setWrong(false);
    setRight("");
    void ask.run(text.trim());
  };
  const samples = samplesOf(card);

  return (
    <div className="flex min-w-0 max-w-prose flex-col gap-6">
      <form
        className="flex flex-col items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
      >
        <label className="flex w-full flex-col gap-1 text-base font-medium">
          Ask it
          <Textarea rows={3} maxLength={1000} placeholder={card.kind === "sort" ? "Write a message for it to sort." : "Write a message for it to reply to."} value={question} onChange={(event) => setQuestion(event.target.value)} />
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
      {samples.length ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-base font-medium">Try one of these</p>
          {samples.map((sample) => (
            <Button
              key={sample}
              variant="quiet"
              className="h-auto min-h-control max-w-full whitespace-normal break-words py-1 text-left aria-disabled:text-muted"
              disabled={!canAsk}
              // Not `disabled`: that would drop the focus of the button just pressed.
              aria-disabled={ask.pending || undefined}
              onClick={() => {
                if (ask.pending) return;
                setQuestion(sample);
                submit(sample);
              }}
            >
              {sample}
            </Button>
          ))}
        </div>
      ) : null}
      {/* The answer's place is kept, so nothing below jumps when it comes. */}
      <div ref={box} tabIndex={-1} aria-live="polite" className="relative border-t pt-4" style={{ minHeight: card.kind === "write" ? 300 : 240 }}>
        {said ? (
          <div className={cn("flex flex-col items-start gap-3", ask.pending && "invisible")}>
            <p className="line-clamp-2 break-words text-dense text-secondary" title={said.question}>
              You asked: {said.question}
            </p>
            <p className="break-words text-figure font-medium">{said.answer}</p>
            {sure !== null ? (
              <div className="w-full">
                <ChanceBar name="How sure it is" share={sure} color="series-1" />
              </div>
            ) : null}
            {!said.is_clear ? (
              <p className="text-base text-secondary">It is not sure. Treat this as a guess.</p>
            ) : sure === null ? (
              <p className="text-base text-secondary">This way of answering does not say how sure it is.</p>
            ) : null}
            {thumbs.data ? (
              <p className="text-base text-secondary">Thank you. Your thumb was counted.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-medium">Was that right?</span>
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
            {thumbs.error ? <p role="alert" className="text-dense text-critical">{thumbs.error.detail}</p> : null}
          </div>
        ) : null}
        {ask.pending || !said ? <p className={cn("text-base text-muted", said && "absolute top-4")}>{ask.pending ? "Thinking…" : "The answer appears here."}</p> : null}
      </div>
    </div>
  );
}
