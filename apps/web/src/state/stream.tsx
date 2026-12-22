"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useStreamNotices } from "@/hooks/useStreamNotices";
import { useLater, useWorkspaceStream } from "@/hooks/useWorkspaceStream";
import { staleBusinesses, staleWaiting, type StreamSignal } from "@/lib/stream";
import { useWorkspace } from "./workspace";

type StreamContext = ReturnType<typeof useWorkspaceStream>;

const Context = createContext<StreamContext | null>(null);

/** One live connection for the active workspace, shared by the shell badge and the screens. */
export function StreamProvider({ children }: { children: ReactNode }) {
  const { activeSlug, detail, refreshWorkspaces } = useWorkspace();
  const notices = useStreamNotices();
  const soon = useLater();
  const onSignal = useCallback(
    (signal: StreamSignal) => {
      notices(signal);
      // Pressed or released elsewhere, or while another business was open.
      if (staleBusinesses(signal)) void refreshWorkspaces();
      // How many wait, at most once a second however busy the stream is.
      else if (staleWaiting(signal)) soon(1000, () => void refreshWorkspaces(), true);
    },
    [notices, refreshWorkspaces, soon],
  );
  const stream = useWorkspaceStream(activeSlug, detail?.recent_decisions, detail?.kpis, onSignal);
  return <Context.Provider value={stream}>{children}</Context.Provider>;
}

export function useStream(): StreamContext {
  const value = useContext(Context);
  if (!value) throw new Error("useStream must be used inside StreamProvider.");
  return value;
}
