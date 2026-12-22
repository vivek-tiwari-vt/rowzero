"use client";

import { useState } from "react";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";

export interface WordGroup {
  title: string;
  line?: string;
  items: ReadonlyArray<readonly [string, string]>;
}

/** The words and their meanings, in two columns read down, with a search over both. */
export function Words({ groups }: { groups: readonly WordGroup[] }) {
  const [find, setFind] = useState("");
  const needle = find.trim().toLowerCase();
  const shown = groups.map((group) => ({ ...group, items: group.items.filter(([term, meaning]) => `${term} ${meaning}`.toLowerCase().includes(needle)) })).filter((group) => group.items.length > 0);
  return (
    <>
      <div className="needs-script flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Search the words" placeholder="Search, such as worth" className="max-w-form" value={find} onChange={(event) => setFind(event.target.value)} />
        <p role="status" className="text-dense text-secondary">
          {shown.length ? "" : "No word matches."}
        </p>
      </div>
      {shown.map((group) => (
        <Section key={group.title} title={group.title} line={group.line}>
          <dl className="gap-x-12 md:columns-2">
            {group.items.map(([term, meaning]) => (
              <div key={term} className="break-inside-avoid border-t py-2">
                <dt className="text-base font-medium">{term}</dt>
                <dd className="text-dense text-secondary">{meaning}</dd>
              </div>
            ))}
          </dl>
        </Section>
      ))}
    </>
  );
}
