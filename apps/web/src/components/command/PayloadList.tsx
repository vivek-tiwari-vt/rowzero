"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { Icon } from "@/components/ui/Icon";
import { KeyValue, KeyValueList } from "@/components/ui/KeyValue";
import type { Decision, SchemaProfile } from "@/lib/api/types";
import { plainValue } from "@/lib/signals";

const ID = "row-payload";

/** `Row payload`, closed: the row's fields as key-value rows, masked fields tagged, and the free-text note in full below. */
export function PayloadList({ decision, profile }: { decision: Decision; profile: SchemaProfile }) {
  const [open, setOpen] = useState(false);
  const kinds = new Map(profile.columns.map((column) => [column.name, column] as const));
  const entries = Object.entries(decision.masked_payload);
  const notes = entries.filter(([name]) => kinds.get(name)?.kind === "free_text" && !kinds.get(name)?.pii_masked);
  const fields = entries.filter(([name]) => !notes.some(([noteName]) => noteName === name));
  return (
    <section className="flex flex-col">
      <div>
        <Button variant="ghost" aria-expanded={open} aria-controls={ID} onClick={() => setOpen(!open)} className="-ml-3">
          Row payload
          <Icon as={open ? ChevronUp : ChevronDown} />
        </Button>
      </div>
      <Disclosure open={open} id={ID}>
        <div className="flex flex-col gap-3 pt-2">
          <KeyValueList>
            {fields.map(([name, value]) => (
              <KeyValue key={name} name={name} masked={kinds.get(name)?.pii_masked ?? false}>
                {kinds.get(name)?.pii_masked ? (
                  <span className="block truncate font-mono text-dense">{plainValue(value)}</span>
                ) : (
                  <span className="num">{value === null || value === undefined ? "—" : plainValue(value)}</span>
                )}
              </KeyValue>
            ))}
          </KeyValueList>
          {notes.map(([name, value]) =>
            value ? (
              <div key={name} className="flex flex-col gap-1">
                <p className="font-mono text-dense text-secondary">{name}</p>
                <p className="max-w-prose text-base text-primary">{String(value)}</p>
              </div>
            ) : null,
          )}
        </div>
      </Disclosure>
    </section>
  );
}
