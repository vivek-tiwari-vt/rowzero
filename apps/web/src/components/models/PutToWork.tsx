import Link from "next/link";
import { useRef } from "react";
import { Button } from "@/components/ui/Button";
import { Note } from "@/components/ui/Note";
import { Section } from "@/components/ui/Section";
import type { GoLive, JobBoard, Model } from "@/lib/api/types";
import type { IndustryWords } from "@/lib/labels";
import { against, builtInName, holderOf, isAnswering, liveOf, stepsDown, type BuiltIn } from "@/lib/models/board";
import { modelName, within } from "@/lib/models/words";

interface Props {
  board: JobBoard;
  /** Every job, to say what else a change moves. */
  boards: readonly JobBoard[];
  candidate: Model | null;
  words: IndustryWords;
  isStopped: boolean;
  builtIn: BuiltIn;
  isPrimary: boolean;
  onPut: (body: GoLive) => void;
  /** The change just made, if it was to this job. */
  done: GoLive | null;
  pending: boolean;
  error: string | null;
  why: string | null;
  ordersHref: string;
}

export function PutToWork({ board, boards, candidate, words, isStopped, builtIn, isPrimary, onPut, done, pending, error, why, ordersHref }: Props) {
  const live = liveOf(board);
  const answers = isAnswering(board.job);
  const holder = holderOf(board, [], builtIn).name;
  const now = live ? `${holder}, no. ${live.number},` : holder;
  const next = candidate && `${modelName(candidate.family)}, no. ${candidate.number}`;
  const status = useRef<HTMLDivElement>(null);
  const put = (model_id: string | null) => {
    status.current?.focus({ preventScroll: true }); // the button pressed is about to go
    onPut({ job: board.job, target: board.target, model_id });
  };
  const past = board.models.filter((model) => model.status === "past");
  return (
    <Section title="Put it to work">
      {/* Always here, so that what changes in it is read aloud. */}
      <div ref={status} role="status" tabIndex={-1} className="flex flex-col gap-3 rounded-md">
        <p className="text-base text-secondary">{now ? `${now} does this job now.` : "Nothing does this job yet."}</p>
        {done ? (
          <Note tone="safe" title="Done">
            The change is in. {answers ? <>New {words.noun.many} show it in their steps; {words.noun.many} already checked keep their answer. </> : null}
            <Link className="text-accent-text underline" href={ordersHref}>
              See the {words.noun.many}
            </Link>
          </Note>
        ) : null}
      </div>
      {candidate ? (
        <div className="flex max-w-prose flex-col items-start gap-2">
          <p className="text-base">
            {answers
              ? `New ${words.noun.many} will be answered by ${within(next!)}, instead of ${within(now!.replace(/,$/, ""))}.`
              : holder
                ? `${next}, takes over from ${within(now!.replace(/,$/, ""))}.`
                : `${next}, starts doing this job.`}
          </p>
          {[...against(candidate, words, isStopped), ...stepsDown(candidate, boards)].map((line) => (
            <p key={line} className="text-dense text-warn">
              {line}
            </p>
          ))}
          <Button variant={isPrimary ? "primary" : "quiet"} pending={pending} disabled={why !== null} onClick={() => put(candidate.id)}>
            Put this model to work
          </Button>
        </div>
      ) : (
        <p className="text-base text-secondary">No tested model is waiting to take over.</p>
      )}
      {past.length || live ? (
        <ul className="flex flex-col">
          {past.map((model) => (
            <li key={model.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
              <span className="min-w-0 break-words text-base">
                {modelName(model.family)}, no. {model.number}, worked before. {stepsDown(model, boards).join(" ")}
              </span>
              <Button variant="quiet" disabled={why !== null || pending} onClick={() => put(model.id)}>
                Put it back
              </Button>
            </li>
          ))}
          {live ? (
            <li className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
              <span className="min-w-0 break-words text-base">{answers ? `${builtInName(builtIn)}, with nothing you made` : board.job === "new_kind" ? "The built-in check, with nothing you made" : "No model for this job"}</span>
              <Button variant="quiet" disabled={why !== null || pending} onClick={() => put(null)}>
                {board.job === "column" ? "Stop using it" : "Give the job back"}
              </Button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {why ? <p className="text-dense text-secondary">{why}</p> : null}
      {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
    </Section>
  );
}
