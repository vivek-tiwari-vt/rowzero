"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { Button } from "@/components/ui/Button";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { useKeepInAddress } from "@/hooks/useAddress";
import { useInsights } from "@/hooks/useInsights";
import { useMoments } from "@/hooks/useMoments";
import { useOrderContext } from "@/hooks/useOrderContext";
import { momentsOf } from "@/lib/chartMoments";
import { cn } from "@/lib/cn";
import { choiceOfAddress, many, shownOf, type Filter } from "@/lib/findings/results";
import { outcomeText, problemOf } from "@/lib/labels";
import { pageAt, withBusiness } from "@/lib/pages";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { ResultsCharts } from "./ResultsCharts";

const RANGES = [
  { value: 50, label: "Newest 50" },
  { value: 200, label: "200" },
  { value: 0, label: "All" },
] as const;
const RANGE_VALUES = RANGES.map((range) => range.value);

/** Results: is it paying off, and what keeps going wrong? Keyed by business, so nothing carries over. */
export function ResultsScreen() {
  const { activeSlug } = useWorkspace();
  return <Results key={activeSlug} slug={activeSlug} />;
}

function Results({ slug }: { slug: string }) {
  const { state } = useStream();
  const { workspaces, error: unopened } = useWorkspace();
  const waiting = workspaces.find((one) => one.slug === slug)?.waiting;
  // As Home: a new order changes the newest id and an answer to a waiting fix changes the count.
  const { insights, error, reload } = useInsights(slug, `${state.decisions[0]?.id ?? "none"} ${waiting ?? ""}`);
  const context = useOrderContext(insights);
  const activity = useMoments(slug);
  // The range and the choice live in the address, so Back and a shared link show the same page.
  const params = useSearchParams();
  const keep = useKeepInAddress();
  const problems = useMemo(() => new Set((insights?.points ?? []).map((point) => point.problem)), [insights]);
  const { newest, problem, status } = choiceOfAddress((name) => params.get(name), RANGE_VALUES, problems);
  // shortcut: the certainty range is not in the address; put it there if a link to it is ever wanted.
  const [sure, setSure] = useState<Filter["sure"]>();
  const filter = useMemo<Filter>(() => ({ ...(problem !== undefined ? { problem } : {}), ...(status ? { status } : {}), ...(sure ? { sure } : {}) }), [problem, status, sure]);
  const router = useRouter();
  const page = pageAt("/app/results");
  const words = context?.words;
  const moments = useMemo(() => (words ? momentsOf(activity?.items ?? [], (_, key) => problemOf(words, key).short, words.noun) : []), [activity, words]);
  const pick = useCallback(
    (picked: Filter) => {
      if ("sure" in picked) setSure(picked.sure);
      keep({ ...("problem" in picked ? { problem: picked.problem ?? null } : {}), ...("status" in picked ? { status: picked.status ?? null } : {}) });
    },
    [keep],
  );
  const open = useCallback((id: string) => router.push(withBusiness(`/app/orders?order=${encodeURIComponent(id)}`, slug)), [router, slug]);

  const header = (
    <PageHeader
      title={page.name}
      question={page.question}
      actions={
        <div className="flex flex-wrap items-center gap-4">
          <SegmentedControl label="How many of the newest" options={RANGES} value={newest} onChange={(value) => keep({ newest: value ? String(value) : null })} />
          <ExplainSwitch />
        </div>
      }
    />
  );
  if (!context || !words) {
    return (
      <PageColumn>
        {header}
        {unopened ? <p className="text-base text-secondary">Nothing can be shown until this business can be opened.</p> : <Skeleton className="h-band" />}
      </PageColumn>
    );
  }

  const chosen = [
    filter.problem !== undefined ? problemOf(words, filter.problem).short : null,
    filter.status ? outcomeText(words, filter.status).word : null,
    filter.sure ? `certainty from ${Math.round(filter.sure.from * 100)} to ${Math.round(Math.min(1, filter.sure.to) * 100)}%` : null,
  ].filter(Boolean);
  const failed = !insights && error !== null;

  return (
    <PageColumn>
      {header}
      {failed && error ? <LoadError error={error} onRetry={reload} /> : null}
      {/* The line that names a choice rests in the column's gap above the first section and takes no room of its own. */}
      <div className="flex flex-col gap-12">
        {/* Always on the page, so the sentence is read out; it lies over the page and stays in view. */}
        <div className="sticky top-0 z-20 -mt-12 h-0">
          <div role="status" tabIndex={-1} className={cn("flex flex-wrap items-center gap-2 text-base text-secondary", chosen.length && "rounded-md border bg-elevated px-3 py-1 shadow-float")}>
            {chosen.length ? (
              <>
                <p>
                  Showing {many(shownOf(insights?.points ?? [], newest || null, filter).points.length, words.noun)}: {chosen.join(", ")}.
                </p>
                <Button
                  variant="quiet"
                  onClick={(event) => {
                    event.currentTarget.parentElement?.focus({ preventScroll: true }); // this button is about to go
                    setSure(undefined);
                    keep({ problem: null, status: null });
                  }}
                >
                  Show all
                </Button>
              </>
            ) : null}
          </div>
        </div>
        <ResultsCharts context={context} insights={insights} failed={failed} newest={newest} filter={filter} onFilter={pick} moments={moments} onOpen={open} />
      </div>
    </PageColumn>
  );
}
