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
import { pageAt } from "@/lib/pages";
import { useAccount } from "@/state/account";
import { useNotifications } from "@/state/notifications";
import { useWorkspace } from "@/state/workspace";
import { ChangeCosts } from "./ChangeCosts";
import { ColumnTable } from "./ColumnTable";
import { FileStep } from "./FileStep";
import { Steps, type Step } from "./Steps";
import { TroubleStep } from "./TroubleStep";

const HEADINGS: Record<Step, string> = { 1: "Choose a table, or a picture of one", 2: "Check what each column means", 3: "Say what trouble looks like" };

/** Add your data: one step at a time. */
export function AddScreen() {
  const [draft, dispatch] = useReducer(reduce, EMPTY);
  const [step, setStep] = useState<Step>(1);
  const [reading, setReading] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const focus = useStepFocus(step);
  const ingest = useConnectIngest();
  const launch = useConnectLaunch();
  const { workspaces } = useWorkspace();
  const { data: me } = useAccount();
  const { notify } = useNotifications();
  const page = pageAt("/app/add");

  const read = async (input: File | string) => {
    const problem = typeof input === "string" ? null : checkFile(input);
    setFileProblem(problem);
    if (problem) return;
    setReading(typeof input === "string" ? baseName(input) : input.name);
    const result = await ingest.run(input);
    setReading(null);
    const next = result ? fromIngest(result.response, result.file) : null;
    if (next) dispatch({ type: "loaded", draft: next });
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
        <Steps step={step} open={[true, draft.kind !== null, draft.kind !== null && missing === null]} onStep={setStep} />
        <Section title={HEADINGS[step]} line={step === 2 ? "Choose the column it should work out, the column with the money, and at least one column a fix can change." : undefined} headingRef={focus.heading}>
        {step === 1 ? (
          <FileStep draft={draft} reading={reading} fileProblem={fileProblem} error={ingest.error} onFile={(file) => void read(file)} onSample={(path) => void read(path)} onNext={() => setStep(2)} />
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
      </div>
    </PageColumn>
  );
}
