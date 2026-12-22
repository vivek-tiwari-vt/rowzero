"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { Note } from "@/components/ui/Note";
import { PageHeader } from "@/components/ui/PageHeader";
import { AskBox } from "./AskBox";
import { GeneratedScreen, type ToolProvider } from "./openui/GeneratedScreen";

interface Props {
  title: string;
  question: string;
  change?: string | null;
  program: string;
  tools: ToolProvider;
  isWriting?: boolean;
  /** What went wrong while writing or saving. */
  error?: { detail: string } | null;
  /** Null when this screen is saved already. */
  save: { run: () => void; pending: boolean; why: string | null; isNext?: boolean } | null;
  whyNoWriting: string | null;
  onChange: (wanted: string) => void;
  onClose: () => void;
}

/** One screen takes the page. */
export function OpenScreen({ title, question, change, program, tools, isWriting = false, error, save, whyNoWriting, onChange, onClose }: Props) {
  const [changing, setChanging] = useState(false);
  const [engineers, setEngineers] = useState(false);
  const [asked, setAsked] = useState(0);
  return (
    <>
      <PageHeader
        title={title}
        question={question === title ? "Written for your question." : question}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="quiet" aria-expanded={changing} disabled={isWriting} onClick={() => setChanging(!changing)}>
              Change it
            </Button>
            {save ? (
              <Button variant={save.isNext && !changing && !isWriting && !save.why ? "primary" : "quiet"} disabled={isWriting || !program || save.why !== null} pending={save.pending} onClick={save.run}>
                Save
              </Button>
            ) : null}
            <Button variant="ghost" icon={RefreshCw} disabled={isWriting} onClick={() => setAsked(asked + 1)}>
              Refresh
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
        }
      />
      {change ? <p className="max-w-prose text-dense text-secondary">Change asked for: {change}</p> : null}
      {save?.why ? <p className="text-dense text-secondary">{save.why}</p> : null}
      {changing ? (
        <AskBox
          label="What should be different?"
          action="Write it again"
          placeholder="Add the fixes that are worth most"
          why={whyNoWriting}
          onAsk={(wanted) => {
            setChanging(false);
            onChange(wanted);
          }}
        />
      ) : null}
      {error ? (
        // The API's sentence says it all, as it is.
        <Note tone="warn" role="alert">
          {error.detail}
        </Note>
      ) : null}
      <GeneratedScreen program={program} tools={tools} isWriting={isWriting} asked={asked} />
      <div>
        <Button variant="ghost" className="-ml-3" aria-expanded={engineers} onClick={() => setEngineers(!engineers)}>
          For engineers
        </Button>
        <Disclosure open={engineers}>
          <pre className="whitespace-pre-wrap break-words rounded-md bg-subtle p-3 font-mono text-dense">{program}</pre>
        </Disclosure>
      </div>
    </>
  );
}
