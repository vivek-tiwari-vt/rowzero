"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { useFocusSoon } from "@/hooks/useFocusSoon";
import { useDataset, useDatasetSearch } from "@/hooks/useHub";
import type { OwnActions } from "@/hooks/useOwnAi";
import type { HubDataset, OwnAiOut } from "@/lib/api/types";
import { sourceNote } from "@/lib/own-ai/licence";

interface Props {
  own: OwnAiOut;
  gather: OwnActions["gather"];
  why: string | null;
}

/** Bring examples in from a public dataset: find it, look at it, say which columns, see its licence. */
export function FromHub({ own, gather, why }: Props) {
  const [text, setText] = useState("");
  const search = useDatasetSearch();
  const preview = useDataset();
  const [box, focusSoon] = useFocusSoon<HTMLDivElement>();
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col items-start gap-2">
      <form
        className="flex w-full max-w-prose flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (search.pending || !text.trim()) return;
          preview.reset();
          void search.run(text.trim());
        }}
      >
        <div className="min-w-0 flex-1">
          <Field label="Or bring them in from a dataset on Hugging Face" value={text} maxLength={120} placeholder="banking77" onChange={(event) => setText(event.target.value)} />
        </div>
        <Button type="submit" variant="quiet" pending={search.pending}>
          Search
        </Button>
      </form>
      {search.error ? <p role="alert" className="text-dense text-critical">{search.error.detail}</p> : null}
      {search.data && !preview.data ? (
        search.data.length ? (
          <ul className="flex w-full flex-col">
            {search.data.slice(0, 8).map((found) => (
              <li key={found.name} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-b-0">
                <span className="min-w-0 break-words text-base">
                  {found.name} <span className="text-dense text-muted">{found.licence ?? "no licence stated"}</span>
                </span>
                <Button variant="ghost" pending={preview.pending} aria-label={`Look at ${found.name}`} onClick={() => {
                  focusSoon();
                  void preview.run(found.name);
                }}
                >
                  Look at it
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-secondary">No dataset by that name.</p>
        )
      ) : null}
      {preview.error ? <p role="alert" className="text-dense text-critical">{preview.error.detail}</p> : null}
      {preview.data ? <Preview
          key={preview.data.name}
          own={own}
          dataset={preview.data}
          gather={gather}
          why={why}
          onBack={() => {
            focusSoon();
            preview.reset();
          }}
        /> : null}
    </div>
  );
}

function Preview({ own, dataset, gather, why, onBack }: Props & { dataset: HubDataset; onBack: () => void }) {
  const columns = dataset.columns.map((column) => ({ value: column, label: column }));
  const [question, setQuestion] = useState(dataset.columns[0] ?? "");
  const [answer, setAnswer] = useState(dataset.columns[1] ?? "");
  const [onlyListed, setOnlyListed] = useState(own.kind === "sort");
  const [mayUse, setMayUse] = useState(false);
  return (
    <div className="flex w-full flex-col items-start gap-3">
      <p className="break-words text-base font-medium">{dataset.name}</p>
      <p className="text-dense text-secondary">{sourceNote(dataset.licence)}</p>
      <div className="flex w-full max-w-prose flex-wrap gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
          The text is in
          <Select label="Column of the text" options={columns} value={question} onChange={setQuestion} />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense">
          The answer is in
          <Select label="Column of the answer" options={columns} value={answer} onChange={setAnswer} />
        </label>
      </div>
      <ul className="flex max-w-prose flex-col gap-1 text-dense text-secondary">
        {dataset.sample.slice(0, 3).map((row, index) => (
          <li key={index} className="break-words">
            {row[question]} <span className="font-medium text-primary">{row[answer]}</span>
          </li>
        ))}
      </ul>
      {own.kind === "sort" ? (
        <Checkbox checked={onlyListed} onChange={setOnlyListed}>
          Only rows whose answer is on my list
        </Checkbox>
      ) : null}
      {dataset.licence === null ? (
        <Checkbox checked={mayUse} onChange={setMayUse}>
          I may use this dataset
        </Checkbox>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="quiet"
          pending={gather.pending}
          disabled={why !== null || !question || !answer}
          onClick={() =>
            void gather
              .run({ source: "hugging_face", dataset: dataset.name, question_column: question, answer_column: answer, only_answers: onlyListed ? own.answers : [], rows: 300, may_use: mayUse })
              .then((made) => made && onBack())
          }
        >
          Bring in up to 300 rows
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Another one
        </Button>
      </div>
      {why ? <p className="text-dense text-secondary">{why}</p> : null}
      {gather.error ? <p role="alert" className="text-dense text-critical">{gather.error.detail}</p> : null}
    </div>
  );
}
