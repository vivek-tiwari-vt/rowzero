"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastTone = "neutral" | "warn" | "critical" | "safe";

const MAX_TOASTS = 3;

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContext {
  items: ToastItem[];
  push: (message: string, tone?: ToastTone) => void;
  remove: (id: number) => void;
}

const Context = createContext<ToastContext | null>(null);

/** Holds at most 3 toasts; `ToastRegion` in the shell renders them. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(0);

  const push = useCallback((message: string, tone: ToastTone = "neutral") => {
    next.current += 1;
    const item = { id: next.current, tone, message };
    setItems((prev) => [...prev, item].slice(-MAX_TOASTS));
  }, []);
  const remove = useCallback((id: number) => setItems((prev) => prev.filter((item) => item.id !== id)), []);

  const value = useMemo(() => ({ items, push, remove }), [items, push, remove]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useToast(): ToastContext {
  const value = useContext(Context);
  if (!value) throw new Error("useToast must be used inside ToastProvider.");
  return value;
}
