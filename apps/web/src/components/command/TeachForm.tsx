"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { Kbd } from "@/components/ui/Kbd";
import { Note } from "@/components/ui/Note";
import { Select } from "@/components/ui/Select";
import { useFeedback } from "@/hooks/useDecisionActions";
import { useFocusOnOpen } from "@/hooks/useFocusOnOpen";
import type { Decision } from "@/lib/api/types";
import { teachSummary } from "@/lib/decision";
import { useWorkspace } from "@/state/workspace";

interface Props {
  decision: Decision;
  classes: string[];
  open: boolean;
  onToggle: () => void;
}

/** Override and teach: the person's label becomes an anchor, and the result reports the holdout Macro-F1. */
export function TeachForm({ decision, classes, open, onToggle }: Props) {
  const { refresh } = useWorkspace();
  const feedback = useFeedback();
  const [label, setLabel] = useState(decision.predicted_class);
  const [reason, setReason] = useState("");
  const form = useFocusOnOpen<HTMLFormElement>(open);
  const result = feedback.data;

  return (
    <section className="flex flex-col">
      <div className="flex items-center justify-between gap-4">
        <Button variant="ghost" aria-expanded={open} aria-controls="teach-form" onClick={onToggle} className="-ml-3">
          Override and teach
          <Icon as={open ? ChevronUp : ChevronDown} />
        </Button>
        <Kbd>O</Kbd>
      </div>
      <Disclosure open={open} id="teach-form">
        <form
          ref={form}
          className="flex flex-col gap-3 pt-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const taught = await feedback.run(decision.id, { corrected_label: label, rationale: reason.trim() || null });
            if (taught) await refresh();
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-dense text-secondary">Correct class</span>
            <Select label="Correct class" options={classes.map((name) => ({ value: name, label: name }))} value={label} onChange={setLabel} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-dense text-secondary">Reason</span>
            <Input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div>
            <Button type="submit" variant="ghost" pending={feedback.pending}>
              Teach
            </Button>
          </div>
        </form>
      </Disclosure>
      <div aria-live="polite" className="mt-3 empty:mt-0">
        {result ? (
          <Note tone="safe" title="Taught">
            {teachSummary(result)} {result.anchor_count} anchors are now in use.
          </Note>
        ) : null}
        {feedback.error ? <ErrorNote error={feedback.error} /> : null}
      </div>
    </section>
  );
}
