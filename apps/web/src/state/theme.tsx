"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LIGHT_CLASS, THEME_KEY, type Theme } from "@/lib/theme";

/** Where the new theme spreads from: the centre of the toggle, in viewport pixels. */
export interface ThemeOrigin {
  x: number;
  y: number;
}

interface ThemeContext {
  theme: Theme;
  toggle: (origin?: ThemeOrigin) => void;
}

const Context = createContext<ThemeContext | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // The inline script has already set the class; state catches up after mount so server and client markup agree.
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(document.documentElement.classList.contains(LIGHT_CLASS) ? "light" : "dark");
  }, []);

  const toggle = useCallback(
    (origin?: ThemeOrigin) => {
      const next: Theme = theme === "dark" ? "light" : "dark";
      const apply = () => {
        document.documentElement.classList.toggle(LIGHT_CLASS, next === "light");
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch {
          // Storage can be blocked; the theme still applies for this visit.
        }
      };
      const still = !origin || typeof document.startViewTransition !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (still) apply();
      else {
        const { x, y } = origin;
        const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
        void document.startViewTransition(apply).ready.then(
          () =>
            document.documentElement.animate(
              { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
              { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
            ),
          () => undefined,
        );
      }
      setTheme(next);
    },
    [theme],
  );

  const value = useMemo(() => ({ theme, toggle }), [theme, toggle]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTheme(): ThemeContext {
  const value = useContext(Context);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider.");
  return value;
}
