"use client";

import { useRef, useState } from "react";
import { BarRows } from "@/components/charts/BarRows";
import { ChartCard } from "@/components/charts/ChartCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { LoadError } from "@/components/ui/LoadError";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useNewestOrder, usePrediction } from "@/hooks/useModels";
import type { ColumnProfile, Decision, Model, Prediction } from "@/lib/api/types";
import type { Datum } from "@/lib/charts";
import { formatAs } from "@/lib/format";
import { columnName, rowName, valueText, type IndustryWords } from "@/lib/labels";
import { choicesOf } from "@/lib/models/data";
import { answerName, modelName, within } from "@/lib/models/words";

interface Props {
  slug: string;
  model: Model | null;
  /** The columns a person may change: no id, no answer. */
  columns: readonly ColumnProfile[];
  words: IndustryWords;
}

export function TryIt({ slug, model, columns, words }: Props) {
  const { loaded, error, reload } = useNewestOrder(slug);
  const order = loaded?.order;
  return (
    <Section title="Try it" line="One real row. Change any value and the answer moves. Nothing is saved.">
      {!model ? (
        <p className="text-base text-secondary">Once a model is made for this job you can try it here.</p>
      ) : error && !loaded ? (
        <LoadError error={error} onRetry={reload} />
      ) : !loaded ? (
        <Skeleton className="h-band" />
      ) : !order ? (
        <p className="text-base text-secondary">
          Trying needs one {words.noun.one} to start from, and none has come in yet.
        </p>
      ) : (
        <Trial key={`${model.id} ${order.id}`} model={model} order={order} columns={columns} words={words} />
      )}
    </Section>
  );
}

function answerRows(said: Prediction, model: Model, words: IndustryWords): Datum[] {
  if (said.chances) {
    return Object.entries(said.chances)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([key, value]) => ({ id: key, label: answerName(words, model, key), value }));
  }
  return model.job === "new_kind" ? [{ id: "odd", label: "How unusual it looks", value: Number(said.answer) }] : [];
}

function Trial({ model, order, columns, words }: { model: Model; order: Decision; columns: readonly ColumnProfile[]; words: IndustryWords }) {
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const fields = useRef<HTMLDivElement>(null);
  const own = order.masked_payload;
  // An emptied box asks with the real value.
  const changed = Object.fromEntries(Object.entries(edits).filter(([, value]) => value !== ""));
  const { answer, isStale, error } = usePrediction(model.id, { ...own, ...changed });
  const rows = answer ? answerRows(answer, model, words) : [];
  const figure = (value: number | string) => valueText(words, model.target, value);
  const finding = !answer
    ? "Asking the model"
    : answer.chances
      ? `It says ${within(rows[0]?.label ?? "")}, ${formatAs("chance", rows[0]?.value ?? null)}`
      : model.job === "new_kind"
        ? `How unusual it looks: ${formatAs("chance", Number(answer.answer))}`
        : `It expects ${figure(answer.answer)}${answer.low == null || answer.high == null ? "" : `, between ${figure(answer.low)} and ${figure(answer.high)}`}`;
  const change = (name: string, value: unknown) => setEdits((held) => ({ ...held, [name]: value }));
  return (
    <>
      <div ref={fields} role="group" aria-label="The values tried" tabIndex={-1} className="grid grid-cols-1 gap-3 rounded-md sm:grid-cols-2 lg:grid-cols-4">
        {columns
          .filter((column) => column.name in own && column.name !== model.target)
          .map((column) => {
            const name = columnName(words, column.name);
            // "in", not "??": a chosen "Not recorded" is null and must stay null.
            const held = column.name in edits ? edits[column.name] : own[column.name];
            const options = choicesOf(column.values ?? [], own[column.name]);
            return (
              <div key={column.name} className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-dense text-secondary" title={name}>
                  {name}
                </span>
                {column.kind === "numeric" ? (
                  <Input type="number" aria-label={name} className="num text-right" value={(held as string | number | null) ?? ""} onChange={(event) => change(column.name, event.target.value === "" ? "" : Number(event.target.value))} />
                ) : (
                  <Select label={name} value={String(held)} options={[...options].map(([text, entry]) => ({ value: text, label: valueText(words, column.name, entry) }))} onChange={(text) => change(column.name, options.get(text))} />
                )}
              </div>
            );
          })}
      </div>
      {Object.keys(edits).length ? (
        <Button
          variant="quiet"
          className="self-start"
          onClick={() => {
            fields.current?.focus({ preventScroll: true }); // this button is about to go
            setEdits({});
          }}
        >
          Put the real values back
        </Button>
      ) : null}
      {error ? <p role="status" className="text-dense text-critical">{error.detail}</p> : null}
      {/* With bars the card says it; read aloud either way. */}
      <p className={rows.length ? "sr-only" : "num text-title font-semibold"} role="status">
        {finding}
        {answer && isStale && !error ? " (asking again…)" : ""}
      </p>
      {rows.length ? (
        <ChartCard
          height={rows.length * 32}
          words={{
            finding: `${finding}${isStale && !error ? " (asking again…)" : ""}`,
            shows: `${modelName(model.family)}, no. ${model.number}, on ${rowName(words, order.external_row_id)} with your changes.`,
            howToRead: "A longer bar is a higher chance.",
            source: "One call to this model. Nothing is stored.",
            table: { head: ["Answer", "Chance"], rows: rows.map((r) => [r.label, formatAs("chance", r.value)]) },
          }}
        >
          {() => <BarRows rows={rows} max={1} format="chance" />}
        </ChartCard>
      ) : null}
    </>
  );
}
