"use client";

import { useReducer, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { PageColumn } from "@/components/ui/PageColumn";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { useConnectIngest } from "@/hooks/useConnectIngest";
import { useConnectLaunch } from "@/hooks/useConnectLaunch";
import { useStepFocus } from "@/hooks/useStepFocus";
import { EMPTY, baseName, buildCreate, checkFile, checkSchema, errorHome, fromIngest, reduce } from "@/lib/connectDraft";
import { fromLaunch } from "@/lib/notifications";
import { withPreset, type SampleTable } from "@/lib/connectDraftSamples";
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useHealth } from "@/state/health";
import { useNotifications } from "@/state/notifications";
import { useWorkspace } from "@/state/workspace";
import { ChangeCosts } from "./ChangeCosts";
import { ColumnTable } from "./ColumnTable";
import { FileStep } from "./FileStep";
import { Ready } from "./Ready";
import { Steps, type Step } from "./Steps";
import { TroubleStep } from "./TroubleStep";

const HEADINGS: Record<Step, string> = { 1: "Choose a table, or a picture of one", 2: "Check what each column means", 3: "Say what trouble looks like" };

/** Add your data: one step at a time. */
export function AddScreen() {
  const [draft, dispatch] = useReducer(reduce, EMPTY);
  const [step, setStep] = useState<Step>(1);
  const [reading, setReading] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const ingest = useConnectIngest();
  const launch = useConnectLaunch();
  const focus = useStepFocus(launch.created ? 4 : step);
  const { workspaces } = useWorkspace();
  const { data: me } = useAccount();
  const { notify } = useNotifications();
  // Only a reader of pictures needs the key; unknown while health is on its way.
  const cannotSee = useHealth().health?.nebius_token_factory.connected === false;
  const page = pageAt("/app/add");

  const read = async (input: File | string, preset?: SampleTable["preset"]) => {
    const problem = typeof input === "string" ? null : checkFile(input, cannotSee);
    setFileProblem(problem);
    if (problem) return;
    setReading(typeof input === "string" ? baseName(input) : input.name);
    const result = await ingest.run(input);
    setReading(null);
    const next = result ? fromIngest(result.response, result.file) : null;
    if (!next) return;
    dispatch({ type: "loaded", draft: preset ? withPreset(next, preset, workspaces.map((one) => one.slug)) : next });
    if (preset) setStep(2); // a sample has every answer filled in
  };
  const start = async () => {
    const { config, file } = buildCreate(draft);
    const created = await launch.run(config, file);
    if (created) notify(fromLaunch(created));
  };

  const missing = checkSchema(draft);
  const home = launch.error ? errorHome(launch.error) : null;

  return (
    <PageColumn>
      <PageHeader title={page.name} question={page.question} />
      {me ? <p className="text-base text-secondary">{me.user ? "Only your team can see what you add." : "Only this browser can see what you add."}</p> : null}
      <div ref={focus.top} className="flex flex-col gap-6">
        {launch.created ? (
          <Section title="Your data is ready" headingRef={focus.heading}>
            <Ready created={launch.created} startError={launch.startError} />
          </Section>
        ) : (
          <>
            <Steps step={step} open={[true, draft.kind !== null, draft.kind !== null && missing === null]} onStep={setStep} />
            <Section title={step === 1 && cannotSee ? "Choose a table" : HEADINGS[step]} line={step === 2 ? "Choose the column it should work out, the column with the money, and at least one column a fix can change." : undefined} headingRef={focus.heading}>
            {step === 1 ? (
              <FileStep draft={draft} cannotSee={cannotSee} reading={reading} fileProblem={fileProblem} error={ingest.error} onFile={(file) => void read(file)} onSample={(path) => void read(path)} onTable={(sample) => void read(sample.path, sample.preset)} onNext={() => setStep(2)} />
            ) : null}
            {step === 2 ? (
              <>
                <ColumnTable draft={draft} dispatch={dispatch} />
                <ChangeCosts draft={draft} dispatch={dispatch} />
                {home === "schema" && launch.error ? <ErrorNote error={launch.error} /> : null}
                <div className="flex flex-wrap items-center gap-4">
                  <Button variant="primary" disabled={missing !== null} onClick={() => setStep(3)}>
                    Say what trouble is
                  </Button>
                  {missing ? (
                    <p role="status" className="text-dense text-secondary">
                      {missing}
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
            {step === 3 ? (
              <TroubleStep draft={draft} dispatch={dispatch} taken={workspaces.map((one) => one.slug)} pending={launch.pending} error={launch.error} onStart={() => void start()} />
            ) : null}
            </Section>
          </>
        )}
      </div>
    </PageColumn>
  );
}
