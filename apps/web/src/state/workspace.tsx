"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, getWorkspace, listWorkspaces } from "@/lib/api/client";
import type { WorkspaceDetail, WorkspaceSummary } from "@/lib/api/types";
import { fromApiError } from "@/lib/notifications";
import { useNotifications } from "./notifications";

export const DEFAULT_WORKSPACE = "fintech_checkout";

export type LoadStatus = "loading" | "ready" | "error";

interface WorkspaceContext {
  workspaces: WorkspaceSummary[];
  workspacesStatus: LoadStatus;
  activeSlug: string;
  setActiveSlug: (slug: string) => void;
  /** Detail of the active workspace; null while it loads, and never a different workspace's detail. */
  detail: WorkspaceDetail | null;
  status: LoadStatus;
  error: ApiError | null;
  refresh: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
}

const Context = createContext<WorkspaceContext | null>(null);

const asApiError = (caught: unknown) => (caught instanceof ApiError ? caught : new ApiError(0, String(caught)));

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const activeSlug = params.get("ws") ?? DEFAULT_WORKSPACE;
  const { notify } = useNotifications();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspacesStatus, setWorkspacesStatus] = useState<LoadStatus>("loading");
  const [loaded, setLoaded] = useState<{ slug: string; detail: WorkspaceDetail } | null>(null);
  const [failed, setFailed] = useState<{ slug: string; error: ApiError } | null>(null);
  const sequence = useRef(0);

  const refreshWorkspaces = useCallback(async () => {
    try {
      setWorkspaces(await listWorkspaces());
      setWorkspacesStatus("ready");
    } catch (caught) {
      setWorkspacesStatus("error");
      notify(fromApiError(asApiError(caught)));
    }
  }, [notify]);

  const refresh = useCallback(async () => {
    const mine = ++sequence.current;
    try {
      const detail = await getWorkspace(activeSlug);
      if (mine !== sequence.current) return;
      setLoaded({ slug: activeSlug, detail });
      setFailed(null);
    } catch (caught) {
      if (mine !== sequence.current) return;
      const error = asApiError(caught);
      setFailed({ slug: activeSlug, error });
      notify(fromApiError(error));
    }
  }, [activeSlug, notify]);

  useEffect(() => {
    void refreshWorkspaces();
  }, [refreshWorkspaces]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setActiveSlug = useCallback(
    (slug: string) => {
      const next = new URLSearchParams(params.toString());
      next.set("ws", slug);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const detail = loaded?.slug === activeSlug ? loaded.detail : null;
  const error = failed?.slug === activeSlug ? failed.error : null;
  const status: LoadStatus = error ? "error" : detail ? "ready" : "loading";

  const value = useMemo(
    () => ({ workspaces, workspacesStatus, activeSlug, setActiveSlug, detail, status, error, refresh, refreshWorkspaces }),
    [workspaces, workspacesStatus, activeSlug, setActiveSlug, detail, status, error, refresh, refreshWorkspaces],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useWorkspace(): WorkspaceContext {
  const value = useContext(Context);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  return value;
}
