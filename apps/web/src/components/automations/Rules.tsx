"use client";

import { Reorder } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import type { useRules } from "@/hooks/useRules";
import type { AutomationCreate, AutomationRule } from "@/lib/api/types";
import { aNoun } from "@/lib/automations/limit";
import { moved, ruleSentence } from "@/lib/automations/rules";
import { cn } from "@/lib/cn";
import type { IndustryWords } from "@/lib/labels";
import { RuleRow } from "./RuleRow";

interface Props {
  rules: ReturnType<typeof useRules>;
  words: IndustryWords;
  examples: readonly AutomationCreate[];
  why: string | null;
  /** Null writes a new one; `start` fills the form. */
  onWrite: (rule: AutomationRule | null, start?: AutomationCreate) => void;
}

export function Rules({ rules: { rules, error, reload, act, enable, order, remove, undo, takeBack }, words, examples, why, onWrite }: Props) {
  // The order while a row is being dragged; saved when it is let go.
  const [dragged, setDragged] = useState<string[] | null>(null);
  const saved = (rules ?? []).map((rule) => rule.id);
  const ids = dragged ?? saved;
  const disabled = why !== null;
  return (
    <Section
      title="Your rules"
      line={`The first rule that fits ${aNoun(words.noun.one)} wins.`}
      actions={
        <Button variant="quiet" data-add-rule disabled={why !== null} onClick={() => onWrite(null)}>
          Add a rule
        </Button>
      }
    >
      {why ? <p className="text-dense text-secondary">{why}</p> : null}
      {error && !rules ? (
        <LoadError error={error} onRetry={reload} />
      ) : !rules ? (
        <Skeleton className="h-band" />
      ) : rules.length ? (
        <Reorder.Group as="ol" axis="y" values={ids} onReorder={setDragged} className="flex flex-col">
          {ids.map((id, place) => {
            const rule = rules.find((one) => one.id === id);
            return rule ? (
              <RuleRow
                key={id}
                rule={rule}
                place={place}
                count={ids.length}
                words={words}
                disabled={disabled}
                busy={act.pending}
                onDrop={() => {
                  if (dragged) order(dragged);
                  setDragged(null);
                }}
                onMove={(by) => order(moved(saved, id, by))}
                onEnable={(on) => void enable(rule, on)}
                onChange={() => onWrite(rule)}
                onRemove={() => remove(rule)}
              />
            ) : null;
          })}
        </Reorder.Group>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="max-w-prose text-base text-secondary">No rule yet. Here are two to start from.</p>
          {examples.map((example) => {
            const said = ruleSentence(words, example);
            return (
              <div key={said} className="flex flex-wrap items-center gap-2">
                <p className="text-base">{said}</p>
                <Button variant="quiet" disabled={why !== null} onClick={() => onWrite(null, example)}>
                  Use this
                </Button>
              </div>
            );
          })}
        </div>
      )}
      {/* Under the list, and its height is kept, so no row moves when the line comes or goes. */}
      <div className={cn("flex flex-col gap-1", rules?.length && "min-h-control")}>
        {undo ? (
          <p role="status" className="flex flex-wrap items-center gap-2 text-base text-secondary">
            {undo.said}
            <Button variant="quiet" autoFocus={undo.takesFocus} pending={act.pending} onClick={takeBack}>
              Undo
            </Button>
          </p>
        ) : null}
        {act.error ? <p role="alert" className="text-dense text-critical">{act.error.detail}</p> : null}
      </div>
    </Section>
  );
}
