"use client";

import { memo, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useActivity, type RunRef } from "@/hooks/useRecord";
import { activityCsvUrl } from "@/lib/api/url";
import { KIND_GROUPS, kindsOf, type KindGroup } from "@/lib/record/kinds";
import { said } from "@/lib/record/said";
import { LogList } from "./LogList";

const NONE: readonly string[] = [];

interface Props {
  workspace: string | null;
  signal: string;
  businessName: (slug: string) => string;
  /** The one business whose new lines arrive by themselves, when others are listed too. */
  liveOnly: string | null;
  onPick: (pick: RunRef) => void;
}

/** Everything it did: by kind and business, searchable, downloadable, with new lines pushed in on top. */
export const Log = memo(function Log({ workspace, signal, businessName, liveOnly, onPick }: Props) {
  const [group, setGroup] = useState<KindGroup | "all">("all");
  const [search, setSearch] = useState("");
  const { held, isStale, error, reload, older } = useActivity(workspace, group, signal);
  const sought = search.trim().toLowerCase();
  const lines = useMemo(
    () =>
      (held?.lines ?? []).flatMap((line) => {
        const business = line.workspace_slug ? businessName(line.workspace_slug) : "";
        return said(line)
          .filter((notice) => `${notice.text} ${business}`.toLowerCase().includes(sought))
          .map((notice) => ({ line, notice, business }));
      }),
    [held, sought, businessName],
  );

  return (
    <Section
      title="Everything it did"
      line={`Newest first. A line about an order opens its steps.${liveOnly ? ` New lines arrive by themselves only for ${liveOnly}, the business in the top bar.` : ""}`}
      actions={
        <a href={activityCsvUrl(workspace, kindsOf(group))} download className="lone-link text-base">
          Download as CSV
        </a>
      }
    >
      <div className="flex flex-wrap gap-2">
        <span className="w-menu">
          <Input type="search" aria-label="Search the lines" placeholder="Search the lines" value={search} onChange={(event) => setSearch(event.target.value)} />
        </span>
        <span className="w-menu">
          <Select label="Kind" options={KIND_GROUPS} value={group} onChange={setGroup} />
        </span>
      </div>
      {error && !isStale ? <LoadError error={error} onRetry={reload} /> : null}
      {!held && !error ? <Skeleton className="h-band" /> : null}
      {held && !isStale && lines.length === 0 ? (
        <p className="text-base text-secondary">{sought
            ? `No loaded line says "${search.trim()}".`
            : workspace && (group === "all" || group === "problems")
              ? "Nothing of this kind is on the record for this business. Parts and sign-ins that failed are listed under Every business."
              : "Nothing of this kind is on the record yet."}</p>
      ) : null}
      <LogList lines={lines} listKey={`${held?.key}|${sought}`} fresh={held?.fresh ?? NONE} isStale={isStale} onPick={onPick} />
      {held ? (
        <p className="text-dense text-muted">
          Search looks through the {held.lines.length} lines loaded here. The download holds the chosen kind and business, whatever is searched.
        </p>
      ) : null}
      {older.error ? <ErrorNote error={older.error} /> : null}
      {held?.next && !isStale ? (
        <div>
          <Button variant="quiet" pending={older.pending} onClick={() => void older.run()}>
            Show older lines
          </Button>
        </div>
      ) : null}
    </Section>
  );
});
