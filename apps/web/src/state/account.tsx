"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useLoad } from "@/hooks/useLoad";
import { getMe } from "@/lib/api/client";

type AccountContext = ReturnType<typeof useLoad<Awaited<ReturnType<typeof getMe>>>>;

const Context = createContext<AccountContext | null>(null);

/** Who is asking, loaded once. `set` takes the answer of signing in, out, up or switching. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const account = useLoad(getMe);
  const { data, error, loading, reload, set } = account;
  const value = useMemo(() => ({ data, error, loading, reload, set }), [data, error, loading, reload, set]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAccount(): AccountContext {
  const value = useContext(Context);
  if (!value) throw new Error("useAccount must be used inside AccountProvider.");
  return value;
}
