"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useGuideFocus } from "@/hooks/useGuideFocus";
import { useShortcuts } from "@/hooks/useShortcuts";
import { GUIDE_KEY, GUIDE_SEEN, GUIDE_STEPS, LAST_STEP, clampStep, moveStep, shouldOpen, type GuideStepId } from "@/lib/guide";
import { useWorkspace } from "./workspace";

type Step = (typeof GUIDE_STEPS)[number];

interface GuideContext {
  /** The current step's index, or null while the tour is closed. */
  index: number | null;
  step: Step | null;
  stepId: GuideStepId | null;
  open: () => void;
  close: () => void;
  next: () => void;
  back: () => void;
}

const Context = createContext<GuideContext | null>(null);

const stored = () => {
  try {
    return localStorage.getItem(GUIDE_KEY);
  } catch {
    return null;
  }
};

/** The guided tour: which step is showing, and the moves between steps, which also change screen. */
export function GuideProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { activeSlug } = useWorkspace();
  const [index, setIndex] = useState<number | null>(null);
  const param = params.get("guide");

  // Local storage is read after mount so server and client markup agree.
  useEffect(() => {
    if (shouldOpen(stored(), param)) setIndex((current) => current ?? 0);
  }, [param]);

  const go = useCallback(
    (to: number) => {
      const at = clampStep(to);
      setIndex(at);
      const route = GUIDE_STEPS[at].route;
      if (route !== pathname) router.push(`${route}?ws=${encodeURIComponent(activeSlug)}`);
    },
    [pathname, router, activeSlug],
  );
  const close = useCallback(() => {
    setIndex(null);
    try {
      localStorage.setItem(GUIDE_KEY, GUIDE_SEEN);
    } catch {
      // Storage can be blocked; the tour is closed for this visit.
    }
  }, []);
  const open = useCallback(() => go(0), [go]);
  const next = useCallback(() => (index === LAST_STEP ? close() : go(moveStep(index ?? 0, 1))), [index, close, go]);
  const back = useCallback(() => go(moveStep(index ?? 0, -1)), [index, go]);

  useShortcuts({ arrowright: next, arrowleft: back }, index !== null);
  // The command center also binds Esc; while the tour is open, Esc ends the tour.
  useShortcuts({ escape: close }, index !== null, true);
  useGuideFocus(index !== null);

  const step = index === null ? null : GUIDE_STEPS[index];
  const value = useMemo(() => ({ index, step, stepId: step?.id ?? null, open, close, next, back }), [index, step, open, close, next, back]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useGuide(): GuideContext {
  const value = useContext(Context);
  if (!value) throw new Error("useGuide must be used inside GuideProvider.");
  return value;
}
