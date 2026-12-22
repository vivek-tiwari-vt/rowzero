"use client";

import { Renderer, type OpenUIError, type ParseResult } from "@openuidev/react-lang";
import { useMemo, useRef, useState } from "react";
import { Note } from "@/components/ui/Note";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";
import { piecesToCome } from "@/lib/screens/programs";
import { AskAgain } from "./AskAgain";
import { library } from "./library";
import { Mode } from "./mode";

export type ToolProvider = Record<string, (args: Record<string, unknown>) => Promise<unknown>>;

interface Props {
  program: string;
  tools: ToolProvider;
  isWriting?: boolean;
  isPreview?: boolean;
  /** Raise it to have every query asked again. */
  asked?: number;
  /** For a preview, which shows no button of its own. */
  onFailed?: (failed: boolean) => void;
}

/** A screen written in OpenUI Lang, drawn from our own pieces. */
export function GeneratedScreen({ program, tools, isWriting = false, isPreview = false, asked = 0, onFailed }: Props) {
  const [toCome, setToCome] = useState(0);
  const [errors, setErrors] = useState<readonly OpenUIError[]>([]);
  const queries = useRef<readonly string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const failed = errors.some((error) => error.source === "query");
  const mode = useMemo(() => ({ isPreview, isWriting, isFailed: failed }), [isPreview, isWriting, failed]);
  const onParse = (result: ParseResult | null) => {
    queries.current = result?.queryStatements.map((query) => query.statementId) ?? [];
    setToCome(piecesToCome(program, result?.meta.unresolved ?? []));
  };
  const onError = (found: OpenUIError[]) => {
    setErrors(found);
    onFailed?.(found.some((error) => error.source === "query"));
  };
  const unread = isWriting ? [] : errors.filter((error) => error.source !== "query" && error.severity !== "warning");

  return (
    <Mode.Provider value={mode}>
      <div ref={box} tabIndex={-1} className={cn("flex flex-col gap-4", isPreview && "flex-1")}>
        {unread.length && !isPreview ? <Note>Some of this screen could not be read. What was understood is shown; the text is under For engineers.</Note> : null}
        {/* An empty loader: each piece holds its own place, so no spinner is wanted. */}
        <Renderer.Root response={program} library={library} toolProvider={tools} queryLoader={<></>} onError={onError} onParseResult={onParse}>
          <AskAgain asked={asked} queries={() => queries.current} />
          {/* A preview's pieces say it themselves, and have no button. */}
          {failed && !isPreview ? (
            // "Try again" goes once the figures load, so the screen takes the focus, at once: a second failure renders nothing.
            <div
              role="alert"
              onClickCapture={(event) => {
                if ((event.target as Element).closest("button")) box.current?.focus({ preventScroll: true });
              }}
              className="flex flex-wrap items-center gap-2 text-base text-secondary"
            >
              <p>Some figures could not be loaded.</p>
              <Renderer.Retry className="press h-control rounded-md border border-strong px-3 font-medium text-primary hover:bg-subtle">Try again</Renderer.Retry>
            </div>
          ) : null}
          {/* Not Renderer.Content, which hides the whole screen when one query fails. */}
          <Renderer.DefaultContent />
        </Renderer.Root>
        {isWriting ? Array.from({ length: program ? toCome : 1 }, (_, at) => <Skeleton key={at} className="h-band" />) : null}
      </div>
    </Mode.Provider>
  );
}
