"use client";

import { useState } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { LimitDots } from "@/components/charts/LimitDots";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { aNoun, CEILING_USD, limitFigures, modeSentence, sliderMax, type FixOrder } from "@/lib/automations/limit";
import type { ExecutionMode } from "@/lib/api/types";
import { formatAs, usd } from "@/lib/format";
import { rowName, type IndustryWords } from "@/lib/labels";
import { capital } from "@/lib/labels/text";

const MODES: { value: ExecutionMode; label: string; save: string }[] = [
  { value: "shadow", label: "Only watch", save: "Only watch from now" },
  { value: "copilot", label: "Always ask", save: "Always ask me" },
  { value: "autonomous", label: "Small fixes alone", save: "Use" },
];

export interface Choice {
  mode: ExecutionMode;
  limit: number;
}

interface Props {
  saved: Choice;
  choice: Choice;
  onChoose: (choice: Choice) => void;
  /** Null while the past orders load. */
  orders: readonly FixOrder[] | null;
  /** The past orders could not be loaded; the page says so above. */
  hasFailed: boolean;
  names: ReadonlyMap<string, string>;
  words: IndustryWords;
  onSave: () => void;
  onOpen: (id: string) => void;
  isPrimary: boolean;
  isChanged: boolean;
  pending: boolean;
  error: string | null;
  why: string | null;
  hasRules: boolean;
  isDemo: boolean;
}

export function HowMuch({ saved, choice, onChoose, orders, hasFailed, names, words, onSave, onOpen, isPrimary, isChanged, pending, error, why, hasRules, isDemo }: Props) {
  // The scale only grows until the next save: one that shrank with the dragged line would run from the pointer.
  const top = Math.max(saved.limit, choice.limit);
  const [held, setHeld] = useState({ saved: saved.limit, top });
  if (held.saved !== saved.limit || top > held.top) setHeld({ saved: saved.limit, top });
  const max = sliderMax(orders ?? [], held.saved === saved.limit ? Math.max(top, held.top) : top);
  // Dragging the line in another mode is choosing "Small fixes alone".
  const setLimit = (limit: number) => onChoose({ mode: "autonomous", limit: Math.min(CEILING_USD, Math.max(0, Math.round(limit) || 0)) });
  const figures = limitFigures(orders ?? [], choice.limit);
  const dots = (orders ?? []).map((o) => ({ id: o.id, cost: o.cost, worth: o.worth, label: rowName(words, names.get(o.id) ?? "") }));
  const mode = MODES.find((m) => m.value === choice.mode)!;

  return (
    <Section title="How much may it do alone?" line="Choose, look at what would have happened, then save. Nothing changes before that.">
      <div className="flex flex-col items-start gap-3">
        <SegmentedControl label="How much it may do alone" options={MODES} value={choice.mode} onChange={(value) => onChoose({ ...choice, mode: value })} disabled={why !== null} />
        {choice.mode === "autonomous" ? (
          <label className="flex items-center gap-2 text-base text-secondary">
            Start fixes by itself up to&nbsp;$
            <span className="w-badge">
              <Input type="number" min={0} max={CEILING_USD} className="num text-right" disabled={why !== null} value={choice.limit} onChange={(event) => setLimit(Number(event.target.value))} />
            </span>
          </label>
        ) : null}
        {orders || !hasFailed ? (
          <dl className="num flex max-w-prose flex-col gap-1 text-base">
            {MODES.map((one) => (
              <div key={one.value} className={one.value === choice.mode ? "text-primary" : "text-muted"}>
                <dt className="inline font-medium">{one.label}: </dt>
                <dd className="inline">{orders ? modeSentence(one.value, choice.limit, orders, words.noun) : <span aria-hidden className="wait-in inline-block h-4 w-1/2 rounded-sm bg-subtle align-middle" />}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {!orders && !hasFailed ? <p className="sr-only">Loading past {words.noun.many}</p> : null}
        {hasRules ? <p className="max-w-prose text-dense text-muted">Your rules below come first; these figures are by the choice above alone.</p> : null}
      </div>
      {orders || !hasFailed ? (
        <ChartCard
          waiting={orders ? null : { kind: "rows" }}
          // The two figures LimitDots keeps above its plot.
          room={
            <div aria-hidden className="invisible flex flex-col">
              <span className="text-dense">.</span>
              <span className="text-figure">.</span>
              <span className="text-dense">.</span>
            </div>
          }
          empty={orders && !orders.length ? `Dots appear once ${aNoun(words.noun.one)} needs a fix.` : null}
          words={{
            finding: !orders ? "" : choice.mode === "autonomous" ? `${figures.started} of ${figures.orders} fixes cost ${usd(choice.limit)} or less` : `Small fixes alone, up to ${usd(choice.limit)}, would start ${figures.started} of ${figures.orders}`,
            shows: "Every past fix by what it costs and what it is worth.",
            howToRead: "Drag the line, or use the arrow keys. Dots left of it would start by themselves.",
            source: `All stored ${words.noun.many} that had a fix. No limit goes above ${usd(CEILING_USD)}.`,
            table: { head: [capital(words.noun.one), "Cost", "Worth"], rows: dots.map((d) => [d.label, formatAs("usd", d.cost), formatAs("usd", d.worth)]) },
          }}
        >
          {() => <LimitDots dots={dots} limit={choice.limit} onLimit={why ? () => undefined : setLimit} max={max} onPick={onOpen} />}
        </ChartCard>
      ) : null}
      <div className="flex flex-col items-start gap-1">
        {isChanged ? (
          <Button variant={isPrimary ? "primary" : "quiet"} pending={pending} disabled={why !== null} onClick={onSave}>
            {choice.mode === "autonomous" ? `Use ${usd(choice.limit)}` : mode.save}
          </Button>
        ) : null}
        {why ? <p className="text-dense text-secondary">{why}</p> : null}
        {isDemo ? <p className="text-dense text-muted">This is a demo business: your change is put back after an idle hour.</p> : null}
        {error ? <p role="alert" className="text-dense text-critical">{error}</p> : null}
      </div>
    </Section>
  );
}
