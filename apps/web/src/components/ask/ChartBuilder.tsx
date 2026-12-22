"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useWords } from "@/components/shell/useWords";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { useKeepInAddress } from "@/hooks/useAddress";
import { columnName } from "@/lib/labels";
import { builtFrom, columnFor, fitted, GROUPS, keyOf, MEASURES, programFor, SHAPES, shapesFor, type As, type Built, type By, type Measure } from "@/lib/screens/programs";
import { GeneratedScreen, type ToolProvider } from "./openui/GeneratedScreen";

const options = <Key extends string>(words: Record<Key, string>, keys = Object.keys(words) as Key[]) => keys.map((value) => ({ value, label: words[value] }));

interface Props {
  tools: ToolProvider;
  /** The columns orders can be grouped by; null until they are known. */
  columns: readonly string[] | null;
  hrefOf: (key: string) => string;
}

const FIRST: Built = { measure: "at_stake_usd", by: "problem", column: "", as: "bars" };

/** One sentence that is the form; the chart is drawn as it is changed. Needs no key. */
export function ChartBuilder({ tools, columns, hrefOf }: Props) {
  const words = useWords();
  // The chart being built is in the address, so Back from the opened screen finds it again.
  const chosen = builtFrom(useSearchParams().get("chart") ?? "") ?? FIRST;
  const keep = useKeepInAddress();
  // The address drops the column while the chart is grouped otherwise.
  const [last, setLast] = useState(chosen.column);
  const column = columnFor(chosen.column, last, columns);
  const by = chosen.by === "column" && !column ? "problem" : chosen.by;
  const choice = fitted({ ...chosen, by, column: by === "column" ? column : "" });
  const change = (part: Partial<Built>) => {
    if (part.column) setLast(part.column);
    keep({ chart: keyOf(fitted({ ...choice, column, ...part })) });
  };
  const groups = (Object.keys(GROUPS) as By[]).filter((group) => shapesFor(choice.measure, group).length && (group !== "column" || column || columns?.length));

  return (
    <Section title="Build a chart" line="Choose the words and the chart is drawn.">
      <div className="flex flex-wrap items-center gap-2 text-base text-primary">
        <span>Show me</span>
        <Select<Measure> className="w-auto" label="Which figure" options={options(MEASURES)} value={choice.measure} onChange={(measure) => change({ measure })} />
        <Select<By> className="w-auto" label="Grouped how" options={options(GROUPS, groups)} value={choice.by} onChange={(by) => change({ by })} />
        {choice.by === "column" ? (
          <Select className="w-auto" label="Which column" options={(columns ?? [column]).map((value) => ({ value, label: columnName(words, value) }))} value={column} onChange={(value) => change({ column: value })} />
        ) : null}
        <span>as</span>
        <Select<As> className="w-auto" label="Drawn as" options={options(SHAPES, shapesFor(choice.measure, choice.by))} value={choice.as} onChange={(as) => change({ as })} />
        <ButtonLink href={hrefOf(keyOf(choice))}>Open as a screen</ButtonLink>
      </div>
      <GeneratedScreen program={programFor(choice, columnName(words, column))} tools={tools} />
    </Section>
  );
}
