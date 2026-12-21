"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useHealthLoad } from "@/hooks/useHealthLoad";

const Context = createContext<ReturnType<typeof useHealthLoad> | null>(null);

/** `/health` once for the whole app: the top bar, the forensics tab and the hardware tile read the same answer. */
export function HealthProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useHealthLoad()}>{children}</Context.Provider>;
}

export function useHealth() {
  const value = useContext(Context);
  if (!value) throw new Error("useHealth must be used inside HealthProvider.");
  return value;
}
