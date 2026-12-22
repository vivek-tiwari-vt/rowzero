"use client";

import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from "react";
import {
  initialNotifications,
  notificationReducer,
  unreadCount,
  visibleToasts,
  type Notification,
  type NotificationDraft,
  type NotificationFilter,
} from "@/lib/notifications";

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
}

const Context = createContext<NotificationsContext | null>(null);

/** shortcut: written to, but no screen reads it since the old frame went; delete it with its `notify` calls. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(notificationReducer, initialNotifications);

  const notify = useCallback((draft: NotificationDraft | null) => {
    if (draft) dispatch({ type: "add", draft, at: Date.now() });
  }, []);
  const markRead = useCallback((filter: NotificationFilter) => dispatch({ type: "read", filter }), []);
  const dismissToast = useCallback((id: number) => dispatch({ type: "dismissToast", id }), []);

  const value = useMemo(
    () => ({
      items: state.items,
      unread: unreadCount(state.items),
      toasts: visibleToasts(state.items),
      notify,
      markRead,
      dismissToast,
    }),
    [state.items, notify, markRead, dismissToast],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNotifications(): NotificationsContext {
  const value = useContext(Context);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider.");
  return value;
}
