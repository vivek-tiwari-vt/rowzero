"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import type { AutomationCreate, Condition } from "@/lib/api/types";
import { OUTCOME_WORDS, ruleSentence, startCondition, type Choice } from "@/lib/automations/rules";
import type { IndustryWords } from "@/lib/labels";
import { ConditionFields } from "./ConditionFields";
import { TryResult } from "./TryResult";

interface Props {
  slug: string;
  start: AutomationCreate;
  /** True for a rule that exists and is being changed. */
  isChange: boolean;
  isStopped: boolean;
  choices: readonly Choice[];
  names: ReadonlyMap<string, string>;
  words: IndustryWords;
  onSave: (body: AutomationCreate) => void;
  pending: boolean;
  error: string | null;
}

/** The sentence itself is the form. */
export function RuleForm({ slug, start, isChange, isStopped, choices, names, words, onSave, pending, error }: Props) {
  const [body, setBody] = useState(start);
  const set = (at: number, next: Condition) => setBody({ ...body, conditions: body.conditions.map((c, i) => (i === at ? next : c)) });
  const isWhole = body.conditions.every((c) => c.value !== "");
  const verb = isChange ? "Save the change" : "Add this rule";
  const save = (effect: string | null) => (
    <div className="flex flex-col items-start gap-1">
      {isWhole ? <p className="max-w-prose break-words pb-2 text-base">{ruleSentence(words, body)}</p> : null}
      {effect !== null ? (
        <p className="num text-base font-medium" role="status">
          {verb}: {effect || `trying it on past ${words.noun.many}…`}
        </p>
      ) : null}
      <Button variant="primary" pending={pending} disabled={!isWhole} onClick={() => onSave(body)}>
        {verb}
      </Button>
      {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      {body.conditions.map((condition, at) => (
        <div key={at} className="flex flex-col gap-2 text-base">
          <div className="flex items-center justify-between gap-2">
            <span className="text-secondary">{at ? "and" : "When"}</span>
            {body.conditions.length > 1 ? <Button icon={X} aria-label={`Remove condition ${at + 1}`} onClick={() => setBody({ ...body, conditions: body.conditions.filter((_, i) => i !== at) })} /> : null}
          </div>
          <ConditionFields condition={condition} choices={choices} onChange={(next) => set(at, next)} />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 text-base">
        <span className="text-secondary">then</span>
        <span className="min-w-0 flex-1">
          <Select
            label="What to do"
            options={Object.entries(OUTCOME_WORDS).map(([value, label]) => ({ value: value as AutomationCreate["outcome"], label }))}
            value={body.outcome}
            onChange={(outcome) => setBody({ ...body, outcome })}
          />
        </span>
        {body.conditions.length < 4 ? <Button onClick={() => setBody({ ...body, conditions: [...body.conditions, startCondition(choices[0])] })}>Add a condition</Button> : null}
      </div>
      {isWhole && !isChange && !isStopped ? (
        <TryResult slug={slug} body={body} names={names} words={words} save={save} />
      ) : (
        <>
          <p className="text-dense text-secondary">
            {!isWhole
              ? "Fill in every number to try the rule."
              : isChange
                ? // The API tries a rule after the ones that exist, so a changed rule would be counted behind its old self.
                  `Past ${words.noun.many} can be tried for a new rule, not for a change to one. The change applies from the next ${words.noun.one} on.`
                : "While everything is stopped, no rule would change anything."}
          </p>
          {save(null)}
        </>
      )}
    </div>
  );
}
