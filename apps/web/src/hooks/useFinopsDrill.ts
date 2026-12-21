import { useCallback } from "react";
import { simulatePreemption } from "@/lib/api/client";
import { fromDrill } from "@/lib/notifications";
import { useNotifications } from "@/state/notifications";
import { useAction } from "./useAction";

export function useFinopsDrill() {
  const action = useAction(simulatePreemption);
  const { notify } = useNotifications();
  const { run: call } = action;
  const run = useCallback(async () => {
    const drill = await call();
    if (drill) notify(fromDrill(drill));
    return drill;
  }, [call, notify]);
  return { ...action, run };
}
