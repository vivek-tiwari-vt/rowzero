"use client";

import { createContext, useCallback, useContext, useMemo, useReducer, useState, type ReactNode } from "react";
import {
  initialNotifications,
  notificationReducer,
  unreadCount,
  visibleToasts,
  type Notification,
  type NotificationDraft,
  type NotificationFilter,
} from "@/lib/notifications";

/** A request from a notification action to select one decision; the grid's selection hook consumes it. */
export interface RowRequest {
  slug: string;
  rowId: string;
}

interface NotificationsContext {
  /** Newest first, at most 50, for the session. */
  items: Notification[];
  unread: number;
  /** The toasts still on screen, newest first, at most three. */
  toasts: Notification[];
  /** Accepts the result of a mapper directly; null (a mapper with nothing to say) does nothing. */
  notify: (draft: NotificationDraft | null) => void;
  markRead: (filter: NotificationFilter) => void;
  dismissToast: (id: number) => void;
  rowRequest: RowRequest | null;
  requestRow: (request: RowRequest) => void;
  consumeRowRequest: () => void;
}

const Context = createContext<NotificationsContext | null>(null);

/** The one place the app tells the visitor anything. Replaces the toast region; the panel and the toasts read from it. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(notificationReducer, initialNotifications);
  const [rowRequest, setRowRequest] = useState<RowRequest | null>(null);

  const notify = useCallback((draft: NotificationDraft | null) => {
    if (draft) dispatch({ type: "add", draft, at: Date.now() });
  }, []);
  const markRead = useCallback((filter: NotificationFilter) => dispatch({ type: "read", filter }), []);
  const dismissToast = useCallback((id: number) => dispatch({ type: "dismissToast", id }), []);
  const consumeRowRequest = useCallback(() => setRowRequest(null), []);

  const value = useMemo(
    () => ({
      items: state.items,
      unread: unreadCount(state.items),
      toasts: visibleToasts(state.items),
      notify,
      markRead,
      dismissToast,
      rowRequest,
      requestRow: setRowRequest,
      consumeRowRequest,
    }),
    [state.items, notify, markRead, dismissToast, rowRequest, consumeRowRequest],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNotifications(): NotificationsContext {
  const value = useContext(Context);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider.");
  return value;
}
