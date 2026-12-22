"use client";

import { useState } from "react";
import { useWords } from "@/components/shell/useWords";
import { ButtonLink } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { columnName } from "@/lib/labels";
import { fitted, GROUPS, keyOf, MEASURES, programFor, SHAPES, shapesFor, type As, type Built, type By, type Measure } from "@/lib/screens/programs";
import { GeneratedScreen, type ToolProvider } from "./openui/GeneratedScreen";

const options = <Key extends string>(words: Record<Key, string>, keys = Object.keys(words) as Key[]) => keys.map((value) => ({ value, label: words[value] }));

interface Props {
  tools: ToolProvider;
  /** The columns orders can be grouped by. */
  columns: readonly string[];
  hrefOf: (key: string) => string;
}

/** One sentence that is the form; the chart is drawn as it is changed. Needs no key. */
export function ChartBuilder({ tools, columns, hrefOf }: Props) {
  const words = useWords();
  const [chosen, setChosen] = useState<Built>({ measure: "at_stake_usd", by: "problem", column: "", as: "bars" });
  const column = columns.includes(chosen.column) ? chosen.column : (columns[0] ?? "");
  const choice = fitted({ ...chosen, column: chosen.by === "column" ? column : "" });
  const change = (part: Partial<Built>) => setChosen({ ...choice, column, ...part });
  const groups = (Object.keys(GROUPS) as By[]).filter((by) => shapesFor(choice.measure, by).length && (by !== "column" || columns.length));

  return (
    <Section title="Build a chart" line="Choose the words and the chart is drawn.">
      <div className="flex flex-wrap items-center gap-2 text-base text-primary">
        <span>Show me</span>
        <Select<Measure> className="w-auto" label="Which figure" options={options(MEASURES)} value={choice.measure} onChange={(measure) => change({ measure })} />
        <Select<By> className="w-auto" label="Grouped how" options={options(GROUPS, groups)} value={choice.by} onChange={(by) => change({ by })} />
        {choice.by === "column" ? (
          <Select className="w-auto" label="Which column" options={columns.map((value) => ({ value, label: columnName(words, value) }))} value={column} onChange={(value) => change({ column: value })} />
        ) : null}
        <span>as</span>
        <Select<As> className="w-auto" label="Drawn as" options={options(SHAPES, shapesFor(choice.measure, choice.by))} value={choice.as} onChange={(as) => change({ as })} />
        <ButtonLink href={hrefOf(keyOf(choice))}>Open as a screen</ButtonLink>
      </div>
      <GeneratedScreen program={programFor(choice, columnName(words, column))} tools={tools} />
    </Section>
  );
}
