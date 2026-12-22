import * as api from "@/lib/api/client";
import type { Session } from "@/lib/api/types";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";

/** Where this account is signed in. */
export function useSessions() {
  const sessions = useLoad(api.listSessions);
  const end = useAction(async (call: () => Promise<Session[]>) => {
    const next = await call();
    sessions.set(next);
    return next;
  });
  return {
    ...sessions,
    end: { pending: end.pending, error: end.error },
    endOne: (id: string) => end.run(() => api.endSession(id)),
    endOthers: () => end.run(api.endOtherSessions),
  };
}
