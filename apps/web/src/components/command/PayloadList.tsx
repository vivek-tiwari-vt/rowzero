import { KeyValue, KeyValueList } from "@/components/ui/KeyValue";
import type { Decision, SchemaProfile } from "@/lib/api/types";
import { plainValue } from "@/lib/signals";
import { Section } from "./Section";

/** The row's fields as key-value rows, masked fields tagged, and the free-text note in full below. */
export function PayloadList({ decision, profile }: { decision: Decision; profile: SchemaProfile }) {
  const kinds = new Map(profile.columns.map((column) => [column.name, column] as const));
  const entries = Object.entries(decision.masked_payload);
  const notes = entries.filter(([name]) => kinds.get(name)?.kind === "free_text" && !kinds.get(name)?.pii_masked);
  const fields = entries.filter(([name]) => !notes.some(([noteName]) => noteName === name));
  return (
    <Section title="Row">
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
    </Section>
  );
}
