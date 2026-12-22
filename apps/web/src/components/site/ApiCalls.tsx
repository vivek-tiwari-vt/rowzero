"use client";

import { useState } from "react";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { count } from "@/lib/front";
import { apiGroups } from "@/lib/siteApi";

/** Every call by subject, with a filter. */
export function ApiCalls({ paths }: { paths: Readonly<Record<string, object>> }) {
  const [find, setFind] = useState("");
  const groups = apiGroups(paths, find);
  const shown = groups.reduce((sum, group) => sum + group.calls.length, 0);
  return (
    <Section title="The API" line="Generated from the API's own description.">
      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Filter the calls" placeholder="Filter, such as decisions" className="max-w-form" value={find} onChange={(event) => setFind(event.target.value)} />
        <p role="status" className="text-dense text-secondary">
          {shown ? count(shown, "call") : "No call matches."}
        </p>
      </div>
      {groups.map((group) => (
        <div key={group.title} className="flex flex-col gap-1">
          <h3 className="text-base font-semibold">{group.title}</h3>
          <p className="text-dense text-secondary">{group.line}</p>
          <ul className="font-mono text-dense">
            {group.calls.map((call) => (
              <li key={call} className="break-all border-t py-1">
                {call}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Section>
  );
}
