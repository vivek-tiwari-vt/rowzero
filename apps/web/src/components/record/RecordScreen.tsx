"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { SidePanel } from "@/components/shell/SidePanel";
import { LoadError } from "@/components/ui/LoadError";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { useObservability, type RunRef } from "@/hooks/useRecord";
import { businessName } from "@/lib/businessName";
import { ORDERS } from "@/lib/findings/record";
import { wordsFor } from "@/lib/labels";
import { pageAt } from "@/lib/pages";
import { useStream } from "@/state/stream";
import { useWorkspace } from "@/state/workspace";
import { Cost } from "./Cost";
import { Log } from "./Log";
import { RunChart } from "./RunChart";
import { Running } from "./Running";
import { Runs } from "./Runs";
import { Speed } from "./Speed";
import { Totals } from "./Totals";

const STRETCHES = [
  { value: 1, label: "1 hour", said: "In the last hour" },
  { value: 24, label: "24 hours", said: "In the last 24 hours" },
  { value: 168, label: "7 days", said: "In the last 7 days" },
];

/** Behind the scenes: is it running, how fast, what did it cost, and everything it did. Keyed by the business in the top bar, which it starts with. */
export function RecordScreen() {
  const { activeSlug } = useWorkspace();
  return <Scenes key={activeSlug} />;
}

function Scenes() {
  const { state } = useStream();
  const { workspaces, activeSlug } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const chosenHours = STRETCHES.find((one) => String(one.value) === params.get("hours"))?.value ?? null;
  const setHours = (value: number) => {
    const next = new URLSearchParams(params);
    next.set("hours", String(value));
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const [business, setBusiness] = useState(activeSlug);
  const [pick, setPick] = useState<RunRef | null>(null);
  const workspace = business || null;
  // One order is held while it is listed, so its steps are asked for once and stay still under a reader.
  const [sample, setSample] = useState<string>();
  const next = state.decisions.some((order) => order.id === sample) ? sample : state.decisions[0]?.id;
  if (next !== sample) setSample(next);
  const signal = [state.decisions[0]?.id, state.latest].filter(Boolean).join(" ");
  const partChanged = state.activity.find((line) => line.kind === "part_down" || line.kind === "part_up")?.id ?? "";
  const { figures, hours, error, reload } = useObservability(chosenHours, workspace, signal);
  const page = pageAt("/app/record");
  const stretch = STRETCHES.find((one) => one.value === hours)?.said ?? "";
  const nameOf = useCallback(
    (slug: string) => {
      const found = workspaces.find((one) => one.slug === slug);
      return found ? businessName(found) : slug;
    },
    [workspaces],
  );
  const chosen = workspaces.find((one) => one.slug === business);
  const words = useMemo(() => (chosen ? wordsFor(chosen.industry_template ?? chosen.slug) : null), [chosen]);
  const noun = words?.noun ?? ORDERS;
  // Live orders are the top bar's; for another business its own slower runs stand in.
  const isElsewhere = business !== "" && business !== activeSlug;
  const shownSample = isElsewhere ? figures?.slowest.find((run) => run.name === "check_order")?.trace_id : next;
  const whose = isElsewhere ? "One of the slower checks of this business" : business ? `A recent ${noun.one}` : `A recent order of ${nameOf(activeSlug)}`;
  const failed = error && !figures;

  return (
    <SidePanel open={pick !== null} onClose={() => setPick(null)} title="Step by step" panel={pick ? <RunChart key={pick.traceId ?? pick.decisionId} pick={pick} /> : null}>
      <PageColumn>
        <PageHeader
          title={page.name}
          question={page.question}
          actions={
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <SegmentedControl label="Stretch of time" options={STRETCHES} value={hours ?? 0} onChange={setHours} />
              <span className="w-menu">
                <Select label="Business" options={[{ value: "", label: "Every business" }, ...workspaces.map((one) => ({ value: one.slug, label: businessName(one) }))]} value={business} onChange={setBusiness} />
              </span>
              <ExplainSwitch />
            </div>
          }
        />
        {failed ? (
          <LoadError error={error} onRetry={reload} />
        ) : (
          <>
            <Totals figures={figures} stretch={stretch} noun={noun} />
            <Speed figures={figures} noun={noun} />
          </>
        )}
        <Running changed={partChanged} />
        {failed ? null : (
          <>
            <Runs
              figures={figures}
              sample={shownSample}
              isRun={isElsewhere}
              line={`${whose}, and the longest runs of the stretch.`}
              none={isElsewhere ? `No check of this business is among the longest runs of the stretch.` : `Start the ${noun.many} and one shows here, step by step.`}
              onPick={setPick}
            />
            <Cost figures={figures} workspace={workspace} signal={signal} onPick={setPick} />
          </>
        )}
        <Log workspace={workspace} signal={signal} noun={noun} isNumbered={words ? Boolean(words.idPrefix) : true} onPick={setPick} />
      </PageColumn>
    </SidePanel>
  );
}
