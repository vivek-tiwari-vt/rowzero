"use client";

import { memo, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Input } from "@/components/ui/Input";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useActivity, useSought, type RunRef } from "@/hooks/useRecord";
import { useNotices } from "@/components/shell/useNotices";
import { isKnownKind } from "@/lib/activity";
import { activityCsvUrl } from "@/lib/api/url";
import type { Noun } from "@/lib/findings/record";
import { KIND_GROUPS, kindsOf, type KindGroup } from "@/lib/record/kinds";
import { capital } from "@/lib/labels/text";
import { needle } from "@/lib/record/shape";
import { LogList } from "./LogList";

const NONE: readonly string[] = [];

interface Props {
  workspace: string | null;
  signal: string;
  noun: Noun;
  /** Whether this business's ids carry a three-digit number, as the demo's do. */
  isNumbered: boolean;
  onPick: (pick: RunRef) => void;
}

/** Everything it did: by kind and business, searched by the server, downloadable, with new lines pushed in on top. */
export const Log = memo(function Log({ workspace, signal, noun, isNumbered, onPick }: Props) {
  const [group, setGroup] = useState<KindGroup | "all">("all");
  const [search, setSearch] = useState("");
  const sought = useSought(search, isNumbered);
  const isShort = search.trim() !== "" && !needle(search, isNumbered);
  const toNotice = useNotices();
  const { held, isStale, error, reload, older } = useActivity(workspace, group, sought, signal);
  const lines = useMemo(
    () =>
      (held?.lines ?? []).flatMap((line) => {
        if (!isKnownKind(line.kind)) return [];
        const notice = toNotice(line);
        // One business needs no name on every line.
        return [{ line, notice, business: workspace ? "" : (notice.business ?? "") }];
      }),
    [held, workspace, toNotice],
  );

  return (
    <Section
      title="Everything it did"
      line={`Newest first. Lines about ${noun.many} open their steps.`}
      actions={
        <a href={activityCsvUrl(workspace, kindsOf(group), sought)} download className="lone-link text-base">
          Download as CSV
        </a>
      }
    >
      <div className="flex flex-wrap gap-2">
        <span className="w-menu">
          <Input type="search" aria-label={`Search by ${noun.one} number or id`} placeholder={`${capital(noun.one)} number or id`} maxLength={80} value={search} onChange={(event) => setSearch(event.target.value)} />
        </span>
        <span className="w-menu">
          <Select label="Kind" options={KIND_GROUPS} value={group} onChange={setGroup} />
        </span>
      </div>
      {isShort ? <p className="text-dense text-muted">Type at least 2 characters to search.</p> : null}
      {error && !isStale ? <LoadError error={error} onRetry={reload} /> : null}
      {!held && !error ? <Skeleton className="h-band" /> : null}
      {held && !isStale && lines.length === 0 ? (
        <p className="text-pretty text-base text-secondary">
          {sought
            ? `No line matches “${search.trim()}”.`
            : !workspace
              ? "Nothing of this kind is on the record yet."
              : `Nothing of this kind is on the record for this business yet.${group === "all" || group === "problems" ? " Parts and sign-ins that failed are listed under Every business." : ""}`}
        </p>
      ) : null}
      <LogList lines={lines} listKey={held?.key ?? ""} fresh={held?.fresh ?? NONE} isStale={isStale} onPick={onPick} />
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
