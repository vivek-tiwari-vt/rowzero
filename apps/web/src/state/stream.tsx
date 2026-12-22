"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useStreamNotices } from "@/hooks/useStreamNotices";
import { useWorkspaceStream } from "@/hooks/useWorkspaceStream";
import { staleBusinesses, type StreamSignal } from "@/lib/stream";
import { useWorkspace } from "./workspace";

type StreamContext = ReturnType<typeof useWorkspaceStream>;

const Context = createContext<StreamContext | null>(null);

/** One live connection for the active workspace, shared by the shell badge and the screens. */
export function StreamProvider({ children }: { children: ReactNode }) {
  const { activeSlug, detail, refreshWorkspaces } = useWorkspace();
  const notices = useStreamNotices();
  const onSignal = useCallback(
    (signal: StreamSignal) => {
      notices(signal);
      // Pressed or released elsewhere, or while another business was open.
      if (staleBusinesses(signal)) void refreshWorkspaces();
    },
    [notices, refreshWorkspaces],
  );
  const stream = useWorkspaceStream(activeSlug, detail?.recent_decisions, detail?.kpis, onSignal);
  return <Context.Provider value={stream}>{children}</Context.Provider>;
}

export function useStream(): StreamContext {
  const value = useContext(Context);
  if (!value) throw new Error("useStream must be used inside StreamProvider.");
  return value;
}
