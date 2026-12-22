"use client";

import { useId, useState } from "react";
import { ExplainSwitch } from "@/components/charts/ExplainSwitch";
import { Button } from "@/components/ui/Button";
import { CardRow } from "@/components/ui/CardRow";
import { Disclosure } from "@/components/ui/Disclosure";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { LoadError } from "@/components/ui/LoadError";
import { Note } from "@/components/ui/Note";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Popover } from "@/components/ui/Popover";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { useWords } from "@/components/shell/useWords";
import { useArenaRun } from "@/hooks/useArenaRun";
import { LANES, laneView } from "@/lib/arena";
import { compared, losses, measure } from "@/lib/findings/proof";
import { utcStamp } from "@/lib/format";
import { parts } from "@/lib/labels/general";
import { pageAt } from "@/lib/pages";
import { useHealth } from "@/state/health";
import { useWorkspace } from "@/state/workspace";
import { Compare } from "./Compare";
import { Drill } from "./Drill";
import { MixUps } from "./MixUps";
import { NewKind } from "./NewKind";
import { PastRuns } from "./PastRuns";

const EXAMPLES = [4, 8, 16, 32].map((value) => ({ value, label: String(value) }));

/** Does it work? Us against the usual tools on the same orders, from stored runs only. */
export function ProofScreen() {
  const { activeSlug } = useWorkspace();
  return <Proof key={activeSlug} slug={activeSlug} />;
}

function Proof({ slug }: { slug: string }) {
  const { state, error, running, runs, isLoading, loadError, reload, run, stop, show } = useArenaRun(slug);
  const words = useWords();
  const { health } = useHealth();
  const [examples, setExamples] = useState(8);
  const [hasNewKind, setNewKind] = useState(true);
  const [open, setOpen] = useState(false);
  const [isSetting, setSetting] = useState(false);
  const engineers = useId();
  const page = pageAt("/app/proof");
  const result = state.summary;
  const { noun } = words;
  const waiting = running || isLoading;
  // Nothing was ever run, or the stored runs could not be read: no frames that only say so.
  const hasNothing = !running && !isLoading && !result && !runs.length;
  const lost = result ? losses(result) : [];
  const skipped = result?.lanes.filter((entry) => entry.status === "skipped") ?? [];
  const nameOf = (id: string) => LANES.find((entry) => entry.id === id)!.name;
  const device = health?.gpu_worker?.device_name;
  const onWhat = device ? `The model worker runs on ${device === "cpu" ? "CPU" : device}.` : "";

  return (
    <PageColumn>
      <PageHeader
        title={page.name}
        question={page.question}
        actions={
          <div className="relative flex flex-wrap items-center gap-2">
            <ExplainSwitch />
            {running ? (
              <Button
                onClick={(event) => {
                  (event.currentTarget.parentElement?.lastElementChild as HTMLElement | null)?.focus(); // to "Run it now": Stop is about to go
                  stop();
                }}
              >
                Stop
              </Button>
            ) : null}
            <Popover
              open={isSetting}
              onClose={() => setSetting(false)}
              align="right"
              // On a narrow screen it hangs from the left of the row: from its own button it would leave the screen.
              rootClassName="max-lg:static"
              className="w-notify max-lg:left-0 max-lg:right-auto max-lg:origin-top-left"
              trigger={
                <Button aria-expanded={isSetting} onClick={() => setSetting(!isSetting)}>
                  Run settings
                </Button>
              }
            >
              <div className="flex flex-col items-start gap-3 p-3">
                <span className="text-base text-secondary">Examples each may learn from</span>
                <SegmentedControl label="Examples each may learn from" options={EXAMPLES} value={examples} onChange={setExamples} disabled={running} />
                <Switch checked={hasNewKind} onChange={setNewKind} disabled={running}>
                  Include the changed later {noun.many}
                </Switch>
              </div>
            </Popover>
            <Button variant="primary" pending={running} onClick={() => void run({ anchor_count: examples, include_zero_day: hasNewKind })}>
              Run it now
            </Button>
          </div>
        }
      />
      {error ? <ErrorNote error={error} /> : null}
      {state.error ? (
        <Note tone="critical" title="The run stopped" role="alert">
          {state.error}
        </Note>
      ) : null}
      {running ? (
        <ul className="grid gap-4 md:grid-cols-3">
          {LANES.map(({ id, name }) => {
            const view = laneView(state, id);
            const share = view.kind === "done" ? 1 : view.kind === "running" && view.total ? view.done / view.total : 0;
            return (
              <li key={id} className="flex flex-col gap-1 text-dense text-secondary">
                {name}
                <ProgressBar value={share} label={`${name} progress`} />
              </li>
            );
          })}
        </ul>
      ) : null}

      {loadError ? <LoadError error={loadError} onRetry={reload} /> : null}
      {hasNothing ? (
        loadError ? null : <p className="text-base text-secondary">Nothing has been run for this business yet. Press Run it now to compare the three.</p>
      ) : (
        <>
      <Section
        title={`On the same ${noun.many}`}
        line={`${state.storedAt ? `${state.storedAt === runs[0]?.created_at ? "The newest stored run" : "An older stored run"}, ${utcStamp(state.storedAt)}. ` : ""}Us, a tree model that needs training and ${parts.readingAi.charAt(0).toLowerCase()}${parts.readingAi.slice(1)}. ${onWhat}`}
      >
        <ul className="flex flex-col gap-1 text-base text-secondary">
          {LANES.map(({ id, name, description }) => (
            <li key={id}>
              <span className="font-medium text-primary">{name}.</span> {description}
              {skipped.some((entry) => entry.lane === id) ? " Skipped in this run." : ""}
            </li>
          ))}
        </ul>
        <CardRow>
          <Compare one={measure("score")} result={result} isWaiting={waiting} noun={noun} howToRead={`How often each kind of ${noun.one} was named correctly, every kind counting the same.`} />
          <Compare one={measure("missed")} result={result} isWaiting={waiting} noun={noun} howToRead={`Money on ${noun.many} that were in trouble and were called fine.`} />
        </CardRow>
        <CardRow>
          <Compare one={measure("alarms")} result={result} isWaiting={waiting} noun={noun} howToRead={`Fine ${noun.many} that were called trouble.`} />
          <Compare one={measure("time")} result={result} isWaiting={waiting} noun={noun} howToRead={`The time to check 25 ${noun.many} together, shared out between them. The AI model answers one ${noun.one} at a time.`} />
        </CardRow>
      </Section>

      <Section title="Where we lose" line="Every measure on which another one did better in this run.">
        {!result || !compared(result) ? (
          <p className="text-base text-secondary">{waiting ? "It is said here once there is a run to read." : "There is no run to judge by."}</p>
        ) : lost.length ? (
          <ul className="flex flex-col gap-1 text-base text-primary">
            {lost.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-primary">Nothing measured in this run beat RowZero. That is one run, not a promise.</p>
        )}
        {result ? (
          <div>
            <Button aria-expanded={open} aria-controls={engineers} onClick={() => setOpen(!open)}>
              For engineers
            </Button>
            <Disclosure open={open} id={engineers}>
              <ul className="flex flex-col gap-1 break-words font-mono text-dense text-secondary">
                {result.lanes.map((entry) => (
                  <li key={entry.lane}>
                    {nameOf(entry.lane)}: {entry.detail || "no detail"}
                  </li>
                ))}
              </ul>
            </Disclosure>
          </div>
        ) : null}
      </Section>

      <Section title="What gets mistaken for what" line={`And what happens when the later ${noun.many} change.`}>
        <CardRow>
          <MixUps result={result} words={words} isWaiting={waiting} />
          <NewKind state={state} noun={noun} />
        </CardRow>
      </Section>

      <Section title="Past runs" line="The newest runs at each number of examples. Choose one to see it above.">
        <PastRuns runs={runs} shown={result?.run_id ?? null} isRunning={running} isLoading={isLoading} noun={noun} onShow={show} />
      </Section>

        </>
      )}

      {/* /finops leads here. */}
      {/* After the runs are known: with none, this one would jump up the page. */}
      {isLoading ? null : (
        <div id="recovery">
          <Section title="Recovery drill" line="Can it lose its machine and carry on?">
            <Drill />
          </Section>
        </div>
      )}
    </PageColumn>
  );
}
