"use client";

import { Button } from "@/components/ui/Button";
import { useEstimate } from "@/hooks/useOwnAi";
import type { HubModel } from "@/lib/api/types";
import { money } from "@/lib/own-ai/cost";
import { fitSentence, GPUS, LICENCE_USE, makerOf, sizeClass } from "@/lib/own-ai/words";

export interface Priced {
  ownId: string;
  rounds: number;
  /** Changes when the examples do. */
  signal: string;
}

interface Props extends Priced {
  name: string;
  /** Null until Hugging Face has said what it is. */
  model: HubModel | null;
  isChosen: boolean;
  onPick: (name: string) => void;
}

/** One model to start from, in plain words, with roughly what training it would cost. */
export function ModelRow({ name, model, isChosen, onPick, ownId, rounds, signal }: Props) {
  const usable = model && model.fit !== "cannot";
  const { estimate, isStale } = useEstimate(ownId, usable ? { ways: ["trained"], base: name, rounds, written_examples: 0, gpu: null } : null, signal);
  const cost = !isStale && estimate?.chosen ? ` To train: about ${money(estimate.low_usd)} to ${money(estimate.high_usd)}.` : "";
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b py-2 last:border-b-0">
      <div className="min-w-0 flex-1 basis-full break-words sm:basis-1/2">
        <p className="text-base font-medium">{model ? `${sizeClass(model.weights)}, by ${makerOf(name)}` : name}</p>
        {model ? <p className="text-micro text-muted">{name}</p> : null}
        {model ? (
          <p className="num text-dense text-secondary">
            {LICENCE_USE[model.licence_use]} ({model.licence ?? "none stated"}). {fitSentence(model)}
            {model.smallest_gpu ? ` Smallest card: ${GPUS[model.smallest_gpu]}.` : ""}
            {cost}
          </p>
        ) : null}
      </div>
      <Button
        variant="quiet"
        aria-pressed={isChosen}
        className={isChosen ? "border-accent bg-accent-soft text-accent-text" : undefined}
        disabled={model?.fit === "cannot"}
        aria-label={`Start from ${name}`}
        onClick={() => onPick(name)}
      >
        {isChosen ? "Chosen" : "Choose"}
      </Button>
    </li>
  );
}
