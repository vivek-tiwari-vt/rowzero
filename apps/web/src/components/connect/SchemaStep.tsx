import type { RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Num } from "@/components/ui/Num";
import type { ApiError } from "@/lib/api/errors";
import { MAX_LEVERS, MIN_LEVER_OPTIONS, checkSchema, type Action, type Draft } from "@/lib/connectDraft";
import { Group } from "./Group";
import { StepHeading } from "./StepHeading";
import { LeverCosts } from "./LeverCosts";
import { SchemaTable } from "./SchemaTable";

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
  return (
    <div className="flex flex-col gap-6">
      <StepHeading headingRef={headingRef}>Say what each column is for</StepHeading>
      <Group
        title="Columns"
        note={`Pick the column to predict and a numeric column that holds the value at risk. Mark one to ${MAX_LEVERS} lever columns, the ones you can change to rescue a row: each needs two to eight distinct values and at least ${MIN_LEVER_OPTIONS} options. Columns that look like personal data are always masked on the server; that cannot be switched off here.`}
        aside={
          <p className="text-dense text-muted">
            <Num className="text-secondary">{Object.keys(draft.levers).length}</Num> of {MAX_LEVERS} levers
          </p>
        }
      >
        <SchemaTable draft={draft} dispatch={dispatch} />
      </Group>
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
