"use client";

import { Select } from "@/components/ui/Select";
import type { Me, OwnAiOut, TrainChoices } from "@/lib/api/types";
import { withWays } from "@/lib/own-ai/cost";
import { WAYS, waysLine, type Way } from "@/lib/own-ai/words";
import { HubPicker } from "./HubPicker";
import { Step } from "./Step";
import { WayCard } from "./WayCard";

interface Props {
  own: OwnAiOut;
  choices: TrainChoices;
  onChange: (choices: TrainChoices) => void;
  /** Null while it is not known. */
  hasKey: boolean | null;
  me: Me | null;
  isDone: boolean;
  /** What a run that is on was started with; null when none is, and the form says it. */
  running: string | null;
}

const ROUNDS = ["1", "2", "3", "5", "10"].map((value) => ({ value, label: value }));
const WRITTEN = ["0", "50", "100", "200", "500"].map((value) => ({ value, label: value === "0" ? "None" : value }));

export function ModelStep({ own, choices, onChange, hasKey, me, isDone, running }: Props) {
  const why = (way: Way): string | null =>
    way === "simple" && own.kind === "write" ? "It only sorts, and this job writes." : way === "instructions" && hasKey === false ? "This needs a Token Factory key, which is not connected." : null;
  const toggle = (way: Way, isOn: boolean) => {
    const ways = isOn ? [...choices.ways, way] : choices.ways.filter((one) => one !== way);
    // With no way chosen there is nothing to price.
    if (ways.length) onChange({ ...withWays(choices, ways), gpu: choices.gpu });
  };
  return (
    <Step title="Which model?" answer={running ?? waysLine(choices.ways, choices.base)} isDone={isDone}>
      <div className="flex flex-col gap-4">
        <p className="max-w-prose text-base text-secondary">Choose one way or several. They all sit the same exam, so you see which is worth it.</p>
        <ul className="grid gap-4 lg:grid-cols-3">
          {(Object.keys(WAYS) as Way[]).map((way) => (
            <li key={way} className="min-w-0">
              <WayCard way={way} ownId={own.id} choices={choices} signal={`${own.examples}`} why={why(way)} onToggle={(isOn) => toggle(way, isOn)} />
            </li>
          ))}
        </ul>
        <div className="flex max-w-prose flex-col gap-2 sm:flex-row">
          {choices.ways.some((way) => way !== "simple") ? (
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
              Rounds of training
              <Select label="Rounds of training" options={ROUNDS} value={String(choices.rounds)} onChange={(value) => onChange({ ...choices, rounds: Number(value) })} />
            </label>
          ) : null}
          {own.kind === "sort" && choices.ways.includes("simple") ? (
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
              Extra examples for word counting
              <Select
                label="Extra examples for word counting"
                options={WRITTEN}
                value={String(choices.written_examples)}
                disabled={hasKey !== true}
                onChange={(value) => onChange({ ...choices, written_examples: Number(value) })}
              />
              <span className="text-secondary">
                {hasKey === false ? "Nebius Token Factory is not connected." : hasKey === null ? "Checking the Token Factory connection." : "You pay for Nemotron to write them even if the checks rule them out. Only word counting can use them, after a clear gain on real examples."}
              </span>
            </label>
          ) : null}
        </div>
        {choices.ways.includes("trained") ? <HubPicker ownId={own.id} rounds={choices.rounds ?? 3} signal={`${own.examples}`} base={choices.base ?? null} me={me} onPick={(base) => onChange({ ...choices, base, gpu: null })} /> : null}
      </div>
    </Step>
  );
}
