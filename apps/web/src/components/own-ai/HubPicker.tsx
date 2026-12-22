"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { useHubModel, useModelSearch } from "@/hooks/useHub";
import type { Me } from "@/lib/api/types";
import { HubAccount } from "./HubAccount";
import { ModelRow, type Priced } from "./ModelRow";

/** The names in services/own_ai/hub.py SUGGESTED; the API marks them but has no list of them. */
const SUGGESTED = ["HuggingFaceTB/SmolLM2-360M-Instruct", "Qwen/Qwen3-1.7B", "Qwen/Qwen3-4B", "nvidia/Llama-3.1-Nemotron-Nano-8B-v1"];

interface Props extends Priced {
  base: string | null;
  me: Me | null;
  onPick: (name: string) => void;
}

function Suggested({ name, base, ...rest }: Priced & { name: string; base: string | null; onPick: (name: string) => void }) {
  const { model } = useHubModel(name);
  return <ModelRow {...rest} name={name} model={model} isChosen={name === base} />;
}

export function HubPicker({ base, me, onPick, ...priced }: Props) {
  const [text, setText] = useState("");
  const search = useModelSearch();
  const chosen = useHubModel(base);
  // Suggested ones first, then as Hugging Face ranks them.
  const found = search.data ? [...search.data].sort((a, b) => Number(b.is_suggested) - Number(a.is_suggested)).slice(0, 8) : null;
  const isListed = base !== null && (SUGGESTED.includes(base) || (found?.some((model) => model.name === base) ?? false));
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p className="text-base font-medium">The model you start from</p>
      <ul className="flex w-full flex-col">
        {SUGGESTED.map((name) => (
          <Suggested key={name} {...priced} name={name} base={base} onPick={onPick} />
        ))}
      </ul>
      <form
        className="flex w-full max-w-prose flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!search.pending && text.trim()) void search.run(text.trim());
        }}
      >
        <div className="min-w-0 flex-1">
          <Field label="Or search Hugging Face" value={text} maxLength={120} onChange={(event) => setText(event.target.value)} />
        </div>
        <Button type="submit" variant="quiet" pending={search.pending}>
          Search
        </Button>
      </form>
      {search.error ? <p className="text-dense text-critical">{search.error.detail}</p> : null}
      {found && !found.length ? <p className="text-base text-secondary">No model by that name.</p> : null}
      {found?.length || (base && !isListed) ? (
        <ul className="flex w-full flex-col">
          {base && !isListed ? <ModelRow {...priced} name={base} model={chosen.model} isChosen onPick={onPick} /> : null}
          {found?.map((model) => (
            <ModelRow key={model.name} {...priced} name={model.name} model={model} isChosen={model.name === base} onPick={onPick} />
          ))}
        </ul>
      ) : null}
      <p className="text-dense text-secondary">Costs are worked out from the price list for your examples.</p>
      {chosen.error ? <p className="text-dense text-critical">{chosen.error.detail}</p> : null}
      {chosen.model?.fit === "needs_account" ? <HubAccount me={me} /> : null}
    </div>
  );
}
