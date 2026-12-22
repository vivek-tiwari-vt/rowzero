"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { SplitBar } from "@/components/charts/SplitBar";
import { useRuleTry } from "@/hooks/useRules";
import type { AutomationCreate, AutomationPreview } from "@/lib/api/types";
import { changedBy, effectWords } from "@/lib/automations/preview";
import type { ChartWords, ColorKey } from "@/lib/charts";
import { capital } from "@/lib/labels/text";
import { aNoun } from "@/lib/automations/limit";
import { formatAs } from "@/lib/format";
import { rowName, type IndustryWords, type Noun } from "@/lib/labels";
import { withBusiness } from "@/lib/pages";

const OUTCOMES: { key: AutomationCreate["outcome"]; label: string; color: ColorKey }[] = [
  { key: "start_fix", label: "Starts by itself", color: "series-1" },
  { key: "ask_person", label: "Asks a person", color: "series-2" },
  { key: "note_only", label: "Only noted", color: "series-5" },
];

const parts = (counts: AutomationPreview["before"]) => OUTCOMES.map((o) => ({ label: o.label, value: counts[o.key] ?? 0, color: o.color }));

function wordsOf(preview: AutomationPreview | null, noun: Noun): ChartWords {
  return {
    finding: preview ? (changedBy(preview) ? `${changedBy(preview)} of ${preview.orders} ${noun.many} would end up differently` : `No past ${noun.one} would end up differently`) : "",
    shows: `What became of past ${noun.many} with a fix, without and with this rule.`,
    howToRead: "Compare the two bars: a colour that grows is where the change goes.",
    source: `The newest stored ${noun.many} with a fix, up to 1,000. The rule is tried at the end of your list.`,
    table: { head: ["", ...OUTCOMES.map((o) => o.label)], rows: preview ? [["Now", ...parts(preview.before).map((p) => p.value)], ["With this rule", ...parts(preview.after).map((p) => p.value)]] : [] },
  };
}

interface Props {
  slug: string;
  body: AutomationCreate;
  names: ReadonlyMap<string, string>;
  words: IndustryWords;
  /** The save button, told what saving would change: "" while the first answer is on its way. */
  save: (effect: string | null) => ReactNode;
}

/** "Try it on past orders", by itself as the sentence changes. Mounted only for a new rule that could change something. */
export function TryResult({ slug, body, names, words, save }: Props) {
  const { preview, outcome, isStale, error } = useRuleTry(slug, { conditions: body.conditions, outcome: body.outcome });
  if (error) {
    return (
      <>
        <p role="status" className="text-dense text-critical">{error.detail}</p>
        {save(null)}
      </>
    );
  }
  return (
    <div className={isStale && preview ? "flex flex-col gap-3 opacity-70" : "flex flex-col gap-3"}>
      <ChartCard words={wordsOf(preview, words.noun)} height={160} waiting={preview ? null : { kind: "bars" }} empty={preview && !preview.orders ? `Bars appear once ${aNoun(words.noun.one)} needs a fix.` : null} legend={OUTCOMES}>
        {() =>
          preview ? (
            <SplitBar
              rows={[
                { id: "before", label: "Now", parts: parts(preview.before) },
                { id: "after", label: "With this rule", parts: parts(preview.after) },
              ]}
            />
          ) : null
        }
      </ChartCard>
      {preview ? (
        <>
          {preview.started_cost_usd || preview.started_worth_usd ? (
            <p className="num text-dense text-secondary">
              The newly started fixes cost {formatAs("usd", preview.started_cost_usd)} and are expected to be worth {formatAs("usd", preview.started_worth_usd)} in all.
            </p>
          ) : null}
          {changedBy(preview) && preview.example_ids.length ? (
            <div className="flex flex-col gap-1">
              <p className="text-dense text-secondary">{capital(words.noun.many)} it would change</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {/* The API puts the changed ones first; the rest only fit the rule. */}
                {preview.example_ids.slice(0, Math.min(5, Math.ceil(changedBy(preview)))).map((id) => (
                  <li key={id}>
                    <Link className="text-base text-accent-text underline" title={names.get(id)} href={withBusiness(`/app/orders?order=${id}`, slug)}>
                      {names.has(id) ? rowName(words, names.get(id)!) : capital(aNoun(words.noun.one))}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
      {save(preview && outcome ? effectWords(preview, outcome, words.noun) : "")}
    </div>
  );
}
