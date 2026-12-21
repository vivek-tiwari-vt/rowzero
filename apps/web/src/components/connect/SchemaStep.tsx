import type { RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Num } from "@/components/ui/Num";
import { Tile } from "@/components/ui/Tile";
import type { ApiError } from "@/lib/api/errors";
import { MAX_LEVERS, MIN_LEVER_OPTIONS, checkSchema, type Action, type Draft } from "@/lib/connectDraft";
import { integer } from "@/lib/format";
import { LeverCosts } from "./LeverCosts";
import { SchemaTable } from "./SchemaTable";
import { StepHeading } from "./StepHeading";

interface Props {
  headingRef: RefObject<HTMLHeadingElement | null>;
  draft: Draft;
  dispatch: (action: Action) => void;
  /** A refusal from Launch that names a column or lever. */
  error: ApiError | null;
  onNext: () => void;
}

export function SchemaStep({ headingRef, draft, dispatch, error, onNext }: Props) {
  const problem = checkSchema(draft);
  const scope = `${integer(draft.rowCount)} ${draft.kind === "image" ? "sample rows" : "rows"}, ${integer(draft.columns.length)} columns`;
  return (
    <div className="flex flex-col gap-6">
      <StepHeading headingRef={headingRef}>Say what each column is for</StepHeading>
      <Tile
        title="Columns"
        scope={scope}
        action={
          <span className="text-micro text-muted">
            <Num>{Object.keys(draft.levers).length}</Num> of {MAX_LEVERS} levers
          </span>
        }
      >
        <p className="max-w-prose text-dense text-secondary">
          Pick the column to predict and a numeric column that holds the value at risk. Mark the levers: columns you can change to rescue a row, each with at least {MIN_LEVER_OPTIONS} options. Columns that look like
          personal data are masked on the server and cannot be switched.
        </p>
        <SchemaTable draft={draft} dispatch={dispatch} />
      </Tile>
      <LeverCosts draft={draft} dispatch={dispatch} />
      {error ? <ErrorNote error={error} /> : null}
      <div className="flex items-center gap-4">
        <Button variant="primary" disabled={problem !== null} onClick={onNext}>
          Set anchors and policy
        </Button>
        {problem ? (
          <p role="status" className="text-dense text-muted">
            {problem}
          </p>
        ) : null}
      </div>
    </div>
  );
}
