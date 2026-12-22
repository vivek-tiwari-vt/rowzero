"use client";

import { useStateField, type StateField } from "@openuidev/react-lang";
import { useWords } from "@/components/shell/useWords";
import { Select } from "@/components/ui/Select";
import { statusName } from "@/lib/findings/screens";
import { outcomeText, problemOf, type IndustryWords } from "@/lib/labels";
import type { Status } from "@/lib/findings/results";

const isStatus = (words: IndustryWords, option: string) => outcomeText(words, option as Status) !== undefined;

export function ChoicePiece({ value, options }: { value: unknown; options: readonly string[] }) {
  const words = useWords();
  const field = useStateField("choice", value as StateField<string | null>);
  const named = (option: string) => (isStatus(words, option) ? statusName(words, option) : problemOf(words, option).short);
  // "fine" is no problem to choose.
  const offered = [...new Set(options)].filter((option) => option !== "fine");
  const label = offered.some((option) => isStatus(words, option)) ? "Show only what happened" : "Show only this problem";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden className="text-base text-primary">
        {label}
      </span>
      <Select
        className="w-auto"
        label={label}
        value={field.value ?? ""}
        onChange={(chosen) => field.setValue(chosen || null)}
        options={[{ value: "", label: "All" }, ...offered.map((option) => ({ value: option, label: named(option) }))]}
      />
    </div>
  );
}
