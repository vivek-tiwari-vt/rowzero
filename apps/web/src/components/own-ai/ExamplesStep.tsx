"use client";

import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { SplitBar } from "@/components/charts/SplitBar";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { ColorKey } from "@/lib/charts";
import type { OwnAiOut } from "@/lib/api/types";
import { integer } from "@/lib/format";
import { cssVar } from "@/lib/palette";
import type { IndustryWords } from "@/lib/labels";
import { examplesLine, problemsFinding, sourceFinding, splitFinding } from "@/lib/own-ai/findings";
import { FEWEST } from "@/lib/own-ai/state";
import { FOUND, PARTS, SOURCES } from "@/lib/own-ai/words";
import { AddExamples } from "./AddExamples";
import { ExampleList } from "./ExampleList";
import { FromHub } from "./FromHub";
import { Step } from "./Step";

interface Props {
  own: OwnAiOut;
  actions: OwnActions;
  words: IndustryWords;
  isPrimary: boolean;
  /** A training is not finished, so examples that have a part cannot change. */
  isLocked: boolean;
  canChange: boolean;
  why: string | null;
}

const COLOURS: ColorKey[] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6"];

export function ExamplesStep({ own, actions, words, isPrimary, isLocked, canChange, why }: Props) {
  const split = own.by_part.exam !== undefined;
  const entries = split
    ? (Object.keys(PARTS) as (keyof typeof PARTS)[]).map((part) => ({ label: PARTS[part], value: own.by_part[part] ?? 0 }))
    : (Object.keys(SOURCES) as (keyof typeof SOURCES)[]).flatMap((source) => (own.by_source[source] ? [{ label: SOURCES[source], value: own.by_source[source]! }] : []));
  const parts = entries.map((entry, index) => ({ ...entry, color: COLOURS[index % COLOURS.length] }));
  const problems = (Object.keys(FOUND) as (keyof typeof FOUND)[]).flatMap((check) => (own.by_check[check] ? [{ id: check, label: FOUND[check], value: own.by_check[check]! }] : []));
  // One full bar of one colour says nothing.
  const hasParts = parts.filter((part) => part.value > 0).length > 1;
  const title = split ? splitFinding(own.by_part) : sourceFinding(own.examples, parts.length);
  const answer = !own.examples ? "None yet." : own.examples < FEWEST ? `${integer(own.examples)} ${own.examples === 1 ? "example" : "examples"}, ${FEWEST} are needed.` : examplesLine(own.examples, split, parts);

  return (
    <Step
      title="What does it learn from?"
      answer={answer}
      isDone={own.examples >= FEWEST}
      folded={
        hasParts ? (
          // shortcut: by group or source, not by answer: the API counts no examples per answer (OwnAiOut.by_answer would do it).
          <div aria-hidden title={parts.map((p) => `${p.label}: ${integer(p.value)}`).join(", ")} className="flex h-2 w-full max-w-prose gap-0.5">
            {parts.map((p) => (p.value ? <span key={p.label} className="min-w-1 rounded-sm" style={{ flexGrow: p.value, flexBasis: 0, background: cssVar(p.color) }} /> : null))}
          </div>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {/* One under the other: a one-line bar beside a list of bars would leave a card half empty. */}
        {own.examples ? (
          <>
            {hasParts ? (
              <ChartCard
                height={96}
                words={{
                  finding: title,
                  shows: split ? "The last training cut the examples into three groups. The exam group is sealed and never learned from." : "Where the examples came from.",
                  howToRead: "The longer the piece, the more examples it holds.",
                  source: `The ${integer(own.examples)} examples of this AI that were not removed.`,
                  table: { head: ["Group", "Examples"], rows: parts.map((p) => [p.label, p.value]) },
                }}
                legend={parts}
              >
                {() => <SplitBar rows={[{ id: "all", label: "Examples", parts }]} />}
              </ChartCard>
            ) : null}
            {problems.length ? (
              <ChartCard
                words={{
                  finding: problemsFinding(problems),
                  shows: "What the clean-up found. Copies are removed, the rest marked and kept.",
                  howToRead: "Each bar counts the examples caught by one check.",
                  source: "The checks run at the start of each training.",
                  table: { head: ["Found", "Examples"], rows: problems.map((p) => [p.label, p.value]) },
                }}
              >
                {() => <BarRows rows={problems} format="count" />}
              </ChartCard>
            ) : null}
          </>
        ) : null}
        {canChange ? (
          <>
            <AddExamples own={own} actions={actions} words={words} isPrimary={isPrimary} why={why} />
            <FromHub own={own} gather={actions.gather} why={why} />
          </>
        ) : null}
        {own.credits.length ? (
          <ul className="flex flex-col gap-1 text-dense text-secondary">
            {own.credits.map((credit) => (
              <li key={credit.address} className="break-words">
                <a className="text-accent-text underline" href={credit.address} rel="noreferrer" target="_blank">
                  {credit.title}
                </a>
                , {credit.licence ? `licence ${credit.licence}` : "no licence stated"}
              </li>
            ))}
          </ul>
        ) : null}
        {own.examples ? <ExampleList own={own} actions={actions} isLocked={isLocked} canChange={canChange} why={why} /> : null}
      </div>
    </Step>
  );
}
