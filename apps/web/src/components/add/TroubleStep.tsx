import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Field } from "@/components/ui/Field";
import { Textarea } from "@/components/ui/Textarea";
import type { ApiError } from "@/lib/api/errors";
import { NAME_MAX, checkLaunch, errorHome, type Action, type Draft } from "@/lib/connectDraft";
import { Examples } from "./Examples";
import { Outcomes } from "./Outcomes";

interface Props {
  draft: Draft;
  dispatch: (action: Action) => void;
  taken: readonly string[];
  pending: boolean;
  error: ApiError | null;
  onStart: () => void;
}

export function TroubleStep({ draft, dispatch, taken, pending, error, onStart }: Props) {
  // Once it is being started, the list may already hold this very name.
  const problem = pending ? null : checkLaunch(draft, taken);
  const inName = error && errorHome(error) === "name";
  return (
    <div className="flex flex-col gap-6">
      <div className="max-w-modal">
        <Field label="A name for this data" maxLength={NAME_MAX} value={draft.name} error={inName ? error.detail : null} onChange={(event) => dispatch({ type: "name", text: event.target.value })} />
      </div>
      <Outcomes draft={draft} dispatch={dispatch} />
      {draft.kind === "image" ? <Examples draft={draft} dispatch={dispatch} /> : null}
      <label className="flex flex-col gap-1 text-base font-medium text-primary">
        What does trouble look like?
        <span className="text-dense font-normal text-secondary">Write it as you would tell a new colleague. Use the column names.</span>
        <Textarea rows={5} className="max-w-prose" value={draft.policy} onChange={(event) => dispatch({ type: "policy", text: event.target.value })} />
      </label>
      {error && !inName ? <ErrorNote error={error} /> : null}
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="primary" pending={pending} disabled={problem !== null} onClick={onStart}>
          Start
        </Button>
        {problem ? (
          <p role="status" className="text-dense text-secondary">
            {problem}
          </p>
        ) : null}
      </div>
    </div>
  );
}
