"use client";

import Image from "next/image";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FileDrop } from "@/components/ui/FileDrop";
import { Note } from "@/components/ui/Note";
import type { ApiError } from "@/lib/api/errors";
import { assetUrl } from "@/lib/api/url";
import { IMAGE_LIMIT_MB, TABLE_LIMIT_MB, type Draft } from "@/lib/connectDraft";
import { integer } from "@/lib/format";

const SAMPLES = [
  { path: "connect_samples/table_shipments.png", name: "A table of shipments" },
  { path: "connect_samples/memo_policy.png", name: "A memo with rules" },
  { path: "connect_samples/dashboard_churn.png", name: "A screen about customers leaving" },
] as const;

interface Props {
  draft: Draft;
  /** Name of the file being read, while a call is in flight. */
  reading: string | null;
  fileProblem: string | null;
  error: ApiError | null;
  onFile: (file: File) => void;
  onSample: (path: string) => void;
  onNext: () => void;
}

export function FileStep({ draft, reading, fileProblem, error, onFile, onSample, onNext }: Props) {
  const pending = reading !== null;
  return (
    <div className="flex flex-col gap-4">
      <FileDrop label="Drop a file here, or choose one" accept=".csv,.parquet,image/png,image/jpeg,image/webp" onFile={onFile} pending={pending}>
        <span className="break-words text-base text-secondary">
          {pending ? `Reading ${reading}…` : `A CSV or Parquet table up to ${TABLE_LIMIT_MB} MB, or a picture of one up to ${IMAGE_LIMIT_MB} MB.`}
        </span>
      </FileDrop>
      <p className="text-dense text-secondary">A picture is sent to the model as it is, with nothing hidden. In a table, personal details are hidden first.</p>
      {fileProblem ? (
        <Note tone="critical" title="This file cannot be used" role="alert">
          {fileProblem}
        </Note>
      ) : null}
      {error ? <ErrorNote error={error} /> : null}
      {error?.status === 503 ? <p className="text-dense text-secondary">Table files do not need that model, so they still work.</p> : null}
      {draft.kind ? (
        <p role="status" className="break-words text-base text-primary">
          Read {draft.fileName}: {integer(draft.rowCount)} rows and {integer(draft.columns.length)} columns.
          {draft.draft?.description ? ` ${draft.draft.description}` : ""}
        </p>
      ) : null}
      <p className="text-base font-medium text-primary">Or try a sample picture</p>
      <ul className="flex flex-wrap gap-4">
        {SAMPLES.map((sample) => (
          <li key={sample.path}>
            <button type="button" disabled={pending} onClick={() => onSample(sample.path)} className="group press flex w-badge flex-col items-start gap-2 text-left disabled:cursor-not-allowed">
              <span className="relative block aspect-video w-full overflow-hidden rounded-md border bg-paper group-hover:border-strong">
                <Image src={assetUrl(sample.path)} alt="" fill sizes="192px" unoptimized className="object-contain" />
              </span>
              <span className="text-dense text-secondary">{sample.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="primary" disabled={!draft.kind || pending} onClick={onNext}>
          Check the columns
        </Button>
        {!draft.kind && !pending ? <p className="text-dense text-secondary">Choose a file or a sample picture.</p> : null}
      </div>
    </div>
  );
}
