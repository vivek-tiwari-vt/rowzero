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
      <div className="flex flex-col gap-1">
        <label className="flex flex-col gap-1 text-base font-medium text-primary">
          What does trouble look like?
          <span className="max-w-prose text-dense font-normal text-secondary">Use column names with above or below and a number, or exact values as in your table. Other sentences are not used.</span>
          <Textarea rows={5} className="max-w-prose" value={draft.policy} onChange={(event) => dispatch({ type: "policy", text: event.target.value })} />
        </label>
        <ul aria-label="Forms that are read" className="text-dense text-secondary">
          <li>A number: boxes above 24</li>
          <li>An exact value, capitals as in the table: Rain</li>
          <li>Words in a text column: note mentions broken seal</li>
        </ul>
      </div>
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
