"use client";

import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { Condition } from "@/lib/api/types";
import { keyOf, numberBox, OPERATOR_WORDS, operatorsFor, startCondition, type Choice } from "@/lib/automations/rules";

/** One condition of the sentence: what, how, and compared with what. Only what fits can be chosen. */
export function ConditionFields({ condition, choices, onChange }: { condition: Condition; choices: readonly Choice[]; onChange: (next: Condition) => void }) {
  const choice = choices.find((one) => one.key === keyOf(condition));
  const { before, after, scale } = numberBox(condition.field, choice?.unit);
  const number = Number(condition.value);
  return (
    <div className="flex flex-col gap-2">
      <Select
        label="What to look at"
        options={choices.map((one) => ({ value: one.key, label: one.label }))}
        value={keyOf(condition)}
        onChange={(key) => onChange(startCondition(choices.find((one) => one.key === key)!))}
      />
      <div className="flex items-center gap-2">
        <span className="shrink-0">
          <Select
            label="How to compare"
            options={operatorsFor(choice?.kind ?? "number").map((op) => ({ value: op, label: OPERATOR_WORDS[op] }))}
            value={condition.op}
            onChange={(op) => onChange({ ...condition, op })}
          />
        </span>
        {choice?.kind === "name" ? (
          <span className="min-w-0 flex-1">
            <Select label="Compared with" options={choice.values} value={String(condition.value)} onChange={(value) => onChange({ ...condition, value: choice.values.find((one) => one.value === value)!.raw })} />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1">
            {before}
            <span className="min-w-0 flex-1">
              <Input
                type="number"
                aria-label={after ? `Compared with, ${after}` : "Compared with"}
                className="num text-right"
                // Empty stays empty while typing: the rule then cannot be saved.
                value={condition.value === "" ? "" : scale === 1 ? number : Math.round(number * scale)}
                onChange={(event) => onChange({ ...condition, value: event.target.value === "" ? "" : Number(event.target.value) / scale })}
              />
            </span>
            {after}
          </span>
        )}
      </div>
    </div>
  );
}
