"use client";

import { Checkbox } from "@/components/ui/Checkbox";
import { Select } from "@/components/ui/Select";
import type { Me, OwnAiOut, TrainChoices } from "@/lib/api/types";
import { withWays } from "@/lib/own-ai/cost";
import { WAYS, type Way } from "@/lib/own-ai/words";
import { HubPicker } from "./HubPicker";
import { Step } from "./Step";

interface Props {
  own: OwnAiOut;
  choices: TrainChoices;
  onChange: (choices: TrainChoices) => void;
  /** Null while it is not known. */
  hasKey: boolean | null;
  me: Me | null;
  isDone: boolean;
}

const ROUNDS = ["1", "2", "3", "5", "10"].map((value) => ({ value, label: value }));
const WRITTEN = ["0", "50", "100", "200", "500"].map((value) => ({ value, label: value === "0" ? "None" : value }));

export function ModelStep({ own, choices, onChange, hasKey, me, isDone }: Props) {
  const why = (way: Way): string | null =>
    way === "simple" && own.kind === "write" ? "It only sorts, and this job writes." : way === "instructions" && hasKey === false ? "This needs a Token Factory key, which is not connected." : null;
  const toggle = (way: Way, isOn: boolean) => {
    const ways = isOn ? [...choices.ways, way] : choices.ways.filter((one) => one !== way);
    // With no way chosen there is nothing to price.
    if (ways.length) onChange({ ...withWays(choices, ways), gpu: choices.gpu });
  };
  return (
    <Step title="Which model?" answer={choices.ways.map((way) => WAYS[way].name).join(", ") + (choices.ways.includes("trained") ? (choices.base ? `, from ${choices.base}` : ", not chosen yet") : "") + "."} isDone={isDone}>
      <div className="flex flex-col gap-4">
        <p className="max-w-prose text-base text-secondary">Choose one way or several. They all sit the same exam, so you see which is worth it.</p>
        <ul className="flex flex-col gap-2">
          {(Object.keys(WAYS) as Way[]).map((way) => (
            <li key={way} className="flex flex-col">
              <Checkbox checked={choices.ways.includes(way)} disabled={why(way) !== null} onChange={(isOn) => toggle(way, isOn)}>
                <span className="font-medium text-primary">{WAYS[way].name}</span>
              </Checkbox>
              <p className="pl-6 text-dense text-secondary">{why(way) ?? WAYS[way].does}</p>
              <p className="pl-6 text-micro text-muted">{WAYS[way].real}</p>
            </li>
          ))}
        </ul>
        {choices.ways.some((way) => way !== "simple") ? (
          <div className="flex max-w-prose flex-wrap gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
              Rounds of training
              <Select label="Rounds of training" options={ROUNDS} value={String(choices.rounds)} onChange={(value) => onChange({ ...choices, rounds: Number(value) })} />
            </label>
            {own.kind === "sort" ? (
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
                Extra examples written by NVIDIA&apos;s Nemotron
                <Select
                  label="Extra written examples"
                  options={WRITTEN}
                  value={String(choices.written_examples)}
                  disabled={hasKey === false}
                  onChange={(value) => onChange({ ...choices, written_examples: Number(value) })}
                />
              </label>
            ) : null}
          </div>
        ) : null}
        {choices.ways.includes("trained") ? <HubPicker ownId={own.id} rounds={choices.rounds ?? 3} signal={`${own.examples}`} base={choices.base ?? null} me={me} onPick={(base) => onChange({ ...choices, base, gpu: null })} /> : null}
      </div>
    </Step>
  );
}
