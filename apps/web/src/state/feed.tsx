"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLoad } from "@/hooks/useLoad";
import { useParts } from "@/hooks/useParts";
import { markRead, mergeLines, toastLines, unreadCount, withoutLines } from "@/lib/activity";
import { listNotifications, markNotificationsSeen } from "@/lib/api/client";
import type { ActivityLine } from "@/lib/api/types";
import { isRealLine } from "@/lib/live";
import { useAccount } from "./account";
import { useStream } from "./stream";

/** Where a guest's browser remembers what was already read. */
const SEEN_KEY = "rowzero-seen";

const storedSince = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};

interface Feed {
  lines: ActivityLine[];
  unread: number;
  /** Lines that arrived while looking, not yet dismissed, newest first. */
  toasts: ActivityLine[];
  /** The id of the last line that arrived, to nudge the bell once for it. */
  latest: string | undefined;
  loading: boolean;
  failed: boolean;
  reload: () => Promise<void>;
  markSeen: () => void;
  dismiss: (id: string) => void;
}

const Context = createContext<Feed | null>(null);

/** The bell's list: what the server stored, with the live lines of the record on top. */
export function FeedProvider({ children }: { children: ReactNode }) {
  const { data: me } = useAccount();
  const { state } = useStream();
  const stored = useLoad(() => listNotifications(me?.user ? null : storedSince()));
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [firstVisit] = useState(() => storedSince() === null);
  // What happened before a guest's first visit is not news: their mark is the newest stored line, by the server's clock.
  const since = firstVisit && me && !me.user && stored.data ? (stored.data.items[0]?.created_at ?? new Date(0).toISOString()) : null;
  useEffect(() => {
    if (since === null || storedSince() !== null) return;
    try {
      localStorage.setItem(SEEN_KEY, since);
    } catch {
      // Storage can be blocked; then every visit is a first one.
    }
  }, [since]);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  const muted = me?.user?.muted_kinds;
  const parts = useParts(state.activity.find((line) => line.kind === "part_down" || line.kind === "part_up")?.id ?? "").data;
  const live = useMemo(() => state.activity.filter((line) => isRealLine(line, parts ?? [])), [state.activity, parts]);
  const list = useMemo(() => stored.data && withoutLines(stored.data, (line) => isRealLine(line, parts ?? [])), [stored.data, parts]);
  const lines = useMemo(() => mergeLines(list?.items ?? [], live, muted ?? []), [list, live, muted]);
  const toasts = useMemo(() => toastLines(live, muted ?? [], dismissed), [live, muted, dismissed]);
  const latest = useMemo(() => mergeLines([], live, muted ?? [])[0]?.id, [live, muted]);

  const dismiss = useCallback((id: string) => setDismissed((previous) => new Set(previous).add(id)), []);
  const markSeen = useCallback(() => {
    const keep = (seen: string) => {
      setSeenAt(seen);
      if (me?.user) return;
      try {
        localStorage.setItem(SEEN_KEY, seen);
      } catch {
        // Storage can be blocked; the count still clears for this visit.
      }
    };
    // A failed call leaves the newest line's time in place, which is enough for this visit.
    void markRead(lines[0]?.created_at, markNotificationsSeen, keep).catch(() => undefined);
  }, [lines, me?.user]);

  // Until it is known who asks, a first visit counts nothing.
  const unread = firstVisit && !me ? 0 : unreadCount(list, lines, seenAt ?? since);
  const value = useMemo(
    () => ({ lines, unread, toasts, latest, loading: stored.loading && !stored.data, failed: stored.error !== null, reload: stored.reload, markSeen, dismiss }),
    [lines, unread, toasts, latest, stored.loading, stored.data, stored.error, stored.reload, markSeen, dismiss],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useFeed(): Feed {
  const value = useContext(Context);
  if (!value) throw new Error("useFeed must be used inside FeedProvider.");
  return value;
}
