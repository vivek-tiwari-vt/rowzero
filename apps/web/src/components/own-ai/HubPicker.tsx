"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { useHubModel, useHubModels, useModelSearch } from "@/hooks/useHub";
import { useEstimates } from "@/hooks/useOwnAi";
import type { Me } from "@/lib/api/types";
import { sizeCostFinding } from "@/lib/own-ai/findings";
import { SUGGESTED } from "@/lib/own-ai/words";
import { HubAccount } from "./HubAccount";
import { ModelTable, type Offered } from "./ModelTable";

interface Props {
  ownId: string;
  rounds: number;
  written: number;
  /** Changes when the examples do. */
  signal: string;
  base: string | null;
  me: Me | null;
  onPick: (name: string) => void;
}

export function HubPicker({ ownId, rounds, written, signal, base, me, onPick }: Props) {
  const [text, setText] = useState("");
  const search = useModelSearch();
  const chosen = useHubModel(base);
  const suggested = useHubModels(SUGGESTED);
  // As Hugging Face ranks them; the suggested ones are above already.
  const found = search.data ? search.data.filter((model) => !SUGGESTED.includes(model.name)).slice(0, 8) : null;
  const isListed = base !== null && (SUGGESTED.includes(base) || (found?.some((model) => model.name === base) ?? false));
  const first: Offered[] = SUGGESTED.map((name, index) => ({ name, model: suggested?.[index] }));
  const more: Offered[] = [...(base && !isListed ? [{ name: base, model: chosen.model ?? (chosen.error ? null : undefined) }] : []), ...(found ?? []).map((model) => ({ name: model.name, model }))];
  const usable = [...first, ...more].flatMap(({ name, model }) => (model && model.fit !== "cannot" ? [name] : []));
  const { estimates, isStale } = useEstimates(ownId, usable, rounds, written, signal);
  const max = Math.max(0, ...Object.values(estimates ?? {}).map((one) => (one?.chosen ? one.high_usd : 0)));
  const sizes = first.map(({ name, model }) => {
    const price = estimates?.[name]?.chosen ? estimates[name] : null;
    return { weights: model?.weights ?? null, low: price?.low_usd ?? null, high: price?.high_usd ?? null };
  });
  const table = { estimates, isStale, max, base, onPick };
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <div>
        <h3 className="text-title font-semibold">{sizeCostFinding(sizes)}</h3>
        <p className="text-dense text-secondary">The model you start from. Prices are worked out from the price list for your examples, each on the cheapest graphics card for the job, all on one scale.</p>
      </div>
      <ModelTable label="Suggested models" rows={first} {...table} />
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
      {search.error ? <p role="alert" className="text-dense text-critical">{search.error.detail}</p> : null}
      {found && !found.length ? <p className="text-base text-secondary">{search.data?.length ? "Every match is in the list above." : "No model by that name."}</p> : null}
      {more.length ? <ModelTable label="Other models" rows={more} {...table} /> : null}
      {chosen.error ? <p role="alert" className="text-dense text-critical">{chosen.error.detail}</p> : null}
      {chosen.model?.fit === "needs_account" ? <HubAccount me={me} /> : null}
    </div>
  );
}
