import type { RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import type { ApiError } from "@/lib/api/errors";
import { NAME_MAX, checkLaunch, errorHome, slugify, type Action, type Draft } from "@/lib/connectDraft";
import { AnchorTable } from "./AnchorTable";
import { ClassEditor } from "./ClassEditor";
import { Group } from "./Group";
import { StepHeading } from "./StepHeading";

interface Props {
  headingRef: RefObject<HTMLHeadingElement | null>;
  draft: Draft;
  dispatch: (action: Action) => void;
  taken: readonly string[];
  pending: boolean;
  error: ApiError | null;
  onLaunch: () => void;
}

export function AnchorStep({ headingRef, draft, dispatch, taken, pending, error, onLaunch }: Props) {
  const problem = checkLaunch(draft, taken);
  const home = error ? errorHome(error) : null;
  const slug = slugify(draft.name);
  return (
    <div className="flex flex-col gap-6">
      <StepHeading headingRef={headingRef}>Name the workspace and state the rule</StepHeading>
      <Group title="Workspace name">
        <Input aria-label="Workspace name" maxLength={NAME_MAX} className="max-w-modal" value={draft.name} onChange={(event) => dispatch({ type: "name", text: event.target.value })} />
        {slug ? (
          <p className="text-dense text-muted">
            Slug <span className="font-mono text-secondary">{slug}</span>
          </p>
        ) : null}
        {error && home === "name" ? <ErrorNote error={error} /> : null}
      </Group>
      <ClassEditor draft={draft} dispatch={dispatch} />
      <AnchorTable draft={draft} dispatch={dispatch} />
      <Group title="Policy" note="Write the rule in plain English. Name columns as they appear in the data.">
        <Textarea aria-label="Policy" rows={5} className="max-w-prose" value={draft.policy} onChange={(event) => dispatch({ type: "policy", text: event.target.value })} />
      </Group>
      {error && home !== "name" ? <ErrorNote error={error} /> : null}
      <div className="flex items-center gap-4">
        <Button variant="primary" pending={pending} disabled={problem !== null} onClick={onLaunch}>
          Launch workspace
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
