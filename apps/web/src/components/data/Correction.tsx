"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import type { OrderContext } from "@/hooks/useOrderContext";
import { aNoun } from "@/lib/automations/limit";
import { problemOf } from "@/lib/labels";

interface Props {
  context: OrderContext;
  /** With `decline` the fix is turned down as well, and teaching is a choice. */
  decline?: boolean;
  pending: boolean;
  /** "" means: turn it down and teach nothing. */
  onSubmit: (label: string) => void;
  onCancel: () => void;
}

/** What this order really is, shown in words before it is saved. */
export function Correction({ context, decline = false, pending, onSubmit, onCancel }: Props) {
  const [label, setLabel] = useState("");
  const options = [
    { value: "", label: decline ? "I am not sure" : "Choose what it really is" },
    ...context.classes.map((name) => ({ value: name, label: problemOf(context.words, name).name })),
  ];
  const noun = context.words.noun.one;
  return (
    <div className="flex flex-col gap-2">
      <Select label="What it really is" options={options} value={label} onChange={setLabel} />
      <p className="text-dense text-secondary">
        {label
          ? `It will save this ${noun} as an example of “${problemOf(context.words, label).name}” and check the score again.`
          : decline
            ? "The fix will be declined. Nothing is taught."
            : `An example teaches it what ${aNoun(noun)} like this really is.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {decline ? (
          <Button variant="primary" pending={pending} onClick={() => onSubmit(label)}>
            {label ? "Decline and teach it" : "Decline"}
          </Button>
        ) : (
          <Button variant="quiet" pending={pending} disabled={!label} onClick={() => onSubmit(label)}>
            Save the example
          </Button>
        )}
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
