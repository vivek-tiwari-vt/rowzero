"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Disclosure } from "@/components/ui/Disclosure";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { useClaim } from "@/hooks/useOwnAi";
import type { ClaimVerdict, OwnAiOut, WorkflowRun } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { shownModel } from "@/lib/own-ai/state";
import { CHECK_OUTCOMES, checkSentence, checkTitle } from "@/lib/own-ai/words";
import { Step } from "./Step";

const TITLE = "Can the score be trusted?";

const verdictWords = ({ outcome, real_score, low, high }: ClaimVerdict) => {
  const real = `The recomputed score is ${real_score.toFixed(1)}, between ${low.toFixed(1)} and ${high.toFixed(1)}.`;
  return outcome === "passed" ? `Passed. ${real}` : outcome === "blocked" ? `Blocked. ${real}` : `There is no figure in that sentence. ${real}`;
};

export function RefereeStep({ own, run }: { own: OwnAiOut; run: WorkflowRun | null }) {
  const model = shownModel(own, run);
  const [hasSeals, setSeals] = useState(false);
  const report = model?.referee;
  const claim = useClaim();
  const [text, setText] = useState("");
  if (!model || !report) return <Step title={TITLE} answer="Once a model has sat the exam, a referee recomputes its score from the stored answers." isDone={false} />;
  const passed = report.checks.filter((check) => check.outcome === "passed").length;
  return (
    <Step title={TITLE} answer={`The referee ${report.outcome === "blocked" ? "blocked it" : "let it through"}: ${passed} of ${report.checks.length} checks passed.`} isDone={false}>
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col">
          {report.checks.map((check) => {
            const [word, tone] = CHECK_OUTCOMES[check.outcome];
            return (
              <li key={check.check} className="flex flex-wrap items-start justify-between gap-2 border-b py-2 last:border-b-0">
                <div className="min-w-0 flex-1 break-words">
                  <p className="text-base">{checkTitle(check)}</p>
                  <p className="num text-dense text-secondary">{checkSentence(check, model.exam?.rows ?? 0)}</p>
                </div>
                <Chip tone={tone}>{word}</Chip>
              </li>
            );
          })}
        </ul>
        <div>
          <Button className="-ml-3" aria-expanded={hasSeals} onClick={() => setSeals(!hasSeals)}>
            <Icon as={ChevronRight} className={cn("transition-transform", hasSeals && "rotate-90")} />
            For engineers
          </Button>
          <Disclosure open={hasSeals}>
            <p className="break-all text-micro text-secondary">The seal of the exam set before training: {report.seal}</p>
          </Disclosure>
        </div>
        <form
          className="flex w-full max-w-prose flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!claim.pending && text.trim()) void claim.run(model.id, text.trim());
          }}
        >
          <p className="basis-full text-dense text-secondary">Type a score. The referee checks it against the stored answers.</p>
          <div className="min-w-0 flex-1">
            <Field label="Try to fool it: claim a score" value={text} maxLength={400} placeholder="This AI scores 97" onChange={(event) => setText(event.target.value)} />
          </div>
          <Button type="submit" variant="quiet" pending={claim.pending} disabled={!text.trim()}>
            Check the claim
          </Button>
        </form>
        <p className="text-base" role="status">
          {claim.data ? verdictWords(claim.data) : null}
        </p>
        {claim.error ? <p role="alert" className="text-dense text-critical">{claim.error.detail}</p> : null}
      </div>
    </Step>
  );
}
