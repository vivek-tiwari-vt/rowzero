"use client";

import { useReducer, useState } from "react";
import { useConnectIngest } from "@/hooks/useConnectIngest";
import { useConnectLaunch } from "@/hooks/useConnectLaunch";
import { useStepFocus } from "@/hooks/useStepFocus";
import { EMPTY, baseName, buildCreate, checkFile, checkSchema, errorHome, fromIngest, reduce } from "@/lib/connectDraft";
import { useToast } from "@/state/toast";
import { useWorkspace } from "@/state/workspace";
import { AddData } from "./AddData";
import { AnchorStep } from "./AnchorStep";
import { SchemaStep } from "./SchemaStep";
import { Steps, type Step } from "./Steps";

/** `/connect`: add data, review the schema, tag anchors and write the policy. One step shows at a time. */
export function ConnectData() {
  const [draft, dispatch] = useReducer(reduce, EMPTY);
  const [step, setStep] = useState<Step>(1);
  const [reading, setReading] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const focus = useStepFocus(step);
  const ingest = useConnectIngest();
  const launch = useConnectLaunch();
  const { workspaces } = useWorkspace();
  const toast = useToast();
  const taken = workspaces.map((workspace) => workspace.slug);

  const read = async (input: File | string) => {
    const name = typeof input === "string" ? baseName(input) : input.name;
    const problem = typeof input === "string" ? null : checkFile(input);
    setFileProblem(problem);
    if (problem) return;
    setReading(name);
    const result = await ingest.run(input);
    setReading(null);
    const next = result ? fromIngest(result.response, result.file) : null;
    if (next) dispatch({ type: "loaded", draft: next });
  };

  const create = async () => {
    const { config, file } = buildCreate(draft);
    const created = await launch.run(config, file);
    if (created) toast.push(`Created ${created.workspace.name} with ${created.anchors_created} anchors and ${created.stream_rows} stream rows`, "safe");
  };

  const schemaReady = draft.kind !== null && checkSchema(draft) === null;
  const launchError = launch.error;
  const home = launchError ? errorHome(launchError) : null;

  return (
    <div ref={focus.top} className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8">
      <Steps step={step} open={[true, draft.kind !== null, schemaReady]} onStep={setStep} />
      {step === 1 ? (
        <AddData
          headingRef={focus.heading}
          draft={draft}
          reading={reading}
          fileProblem={fileProblem}
          error={ingest.error}
          onFile={(file) => void read(file)}
          onSample={(path) => void read(path)}
          onNext={() => setStep(2)}
        />
      ) : null}
      {step === 2 ? <SchemaStep headingRef={focus.heading} draft={draft} dispatch={dispatch} error={home === "schema" ? launchError : null} onNext={() => setStep(3)} /> : null}
      {step === 3 ? <AnchorStep headingRef={focus.heading} draft={draft} dispatch={dispatch} taken={taken} pending={launch.pending} error={launchError} onLaunch={() => void create()} /> : null}
    </div>
  );
}
