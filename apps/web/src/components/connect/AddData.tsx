"use client";

import { FileCheck } from "lucide-react";
import Image from "next/image";
import type { RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FileDrop } from "@/components/ui/FileDrop";
import { Icon } from "@/components/ui/Icon";
import { Note } from "@/components/ui/Note";
import { Num } from "@/components/ui/Num";
import type { ApiError } from "@/lib/api/errors";
import { assetUrl } from "@/lib/api/url";
import { IMAGE_LIMIT_MB, TABLE_LIMIT_MB, baseName, type Draft } from "@/lib/connectDraft";
import { integer } from "@/lib/format";
import { Group } from "./Group";
import { StepHeading } from "./StepHeading";

export const SAMPLES = ["connect_samples/table_shipments.png", "connect_samples/memo_policy.png", "connect_samples/dashboard_churn.png"] as const;

interface Props {
  headingRef: RefObject<HTMLHeadingElement | null>;
  draft: Draft;
  /** Name of the file being read, while a call is in flight. */
  reading: string | null;
  fileProblem: string | null;
  error: ApiError | null;
  onFile: (file: File) => void;
  onSample: (path: string) => void;
  onNext: () => void;
}

function Loaded({ draft }: { draft: Draft }) {
  if (draft.kind === "table") {
    return (
      <p className="flex items-center gap-2 text-base text-primary">
        <Icon as={FileCheck} className="text-safe" />
        <span>
          <span className="font-mono text-dense">{draft.fileName}</span> has <Num>{integer(draft.rowCount)}</Num> rows and <Num>{integer(draft.columns.length)}</Num> columns.
        </span>
      </p>
    );
  }
  if (draft.kind === "image" && draft.draft) {
    const { description, model, usage } = draft.draft;
    return (
      <div className="flex items-start gap-2">
        <Icon as={FileCheck} className="mt-0.5 text-safe" />
        <div className="flex flex-col gap-1">
          <p className="max-w-prose text-base text-primary">{description}</p>
          <p className="text-dense text-secondary">
            Read by <span className="font-mono">{model}</span> with <Num>{integer(usage.prompt_tokens)}</Num> prompt and <Num>{integer(usage.completion_tokens)}</Num> completion tokens.
          </p>
        </div>
      </div>
    );
  }
  return null;
}

export function AddData({ headingRef, draft, reading, fileProblem, error, onFile, onSample, onNext }: Props) {
  const pending = reading !== null;
  return (
    <div className="flex flex-col gap-6">
      <StepHeading headingRef={headingRef}>Add a table, or an image of one</StepHeading>
      <div className="flex flex-col gap-3">
        <FileDrop label="Drop a file here, or choose one" accept=".csv,.parquet,image/png,image/jpeg,image/webp" onFile={onFile} pending={pending}>
          {pending ? (
            <span className="flex items-center gap-2 text-base text-secondary">
              <span className="spinner" aria-hidden />
              Reading <span className="font-mono text-dense">{reading}</span>
            </span>
          ) : (
            <span className="text-base text-secondary">
              A CSV or Parquet table up to {TABLE_LIMIT_MB} MB, or a PNG, JPEG or WebP image up to {IMAGE_LIMIT_MB} MB.
            </span>
          )}
        </FileDrop>
        <p className="text-dense text-secondary">Uploaded images are sent to the model unredacted.</p>
        {fileProblem ? (
          <Note tone="critical" title="This file cannot be used" role="alert">
            {fileProblem}
          </Note>
        ) : null}
        {error ? (
          <>
            <ErrorNote error={error} />
            {error.status === 503 ? <p className="text-dense text-secondary">Table files do not use the model, so they still work.</p> : null}
          </>
        ) : null}
        {draft.kind ? <Loaded draft={draft} /> : null}
      </div>
      <Group title="Or try a sample image">
        <ul className="flex flex-wrap gap-4">
          {SAMPLES.map((path) => (
            <li key={path}>
              <button type="button" disabled={pending} onClick={() => onSample(path)} className="group press flex w-badge flex-col items-start gap-2 text-left disabled:cursor-not-allowed">
                <span className="relative block aspect-video w-full overflow-hidden rounded-md border bg-paper group-hover:border-strong">
                  <Image src={assetUrl(path)} alt="" fill sizes="192px" unoptimized className="object-contain" />
                </span>
                <span className="font-mono text-dense text-secondary">{baseName(path)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Group>
      <div>
        <Button variant="primary" disabled={!draft.kind || pending} onClick={onNext}>
          Review schema
        </Button>
      </div>
    </div>
  );
}
