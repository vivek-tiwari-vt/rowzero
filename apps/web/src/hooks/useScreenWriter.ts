import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, writeScreen } from "@/lib/api/client";
import { failedDraft, startDraft, type Base, type Draft } from "@/lib/screens/draft";

/** Has a screen written, line by line. `draft` is null until one is asked for. Leaving stops the writing. */
export function useScreenWriter(slug: string) {
  const [draft, setDraft] = useState<(Draft & { error: ApiError | null }) | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const close = useCallback(() => {
    running.current?.abort();
    setDraft(null);
  }, []);

  const write = useCallback(
    async (asked: string, base?: Base) => {
      running.current?.abort();
      const mine = new AbortController();
      running.current = mine;
      const started = startDraft(asked, base);
      let lines = "";
      const show = (next: Draft, error: ApiError | null = null) => mine === running.current && !mine.signal.aborted && setDraft({ ...next, error });
      show(started);
      try {
        const program = await writeScreen(slug, { question: asked, program: base?.program }, (line) => show({ ...started, program: (lines += line) }), mine.signal);
        show({ ...started, program, isWhole: true, isWriting: false });
      } catch (caught) {
        const error = caught instanceof ApiError ? caught : new ApiError(0, "The screen could not be written. Ask again.");
        show(failedDraft(asked, lines, base), error);
      }
    },
    [slug],
  );

  return { draft, write, close };
}
