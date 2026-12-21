import { simulatePreemption } from "@/lib/api/client";
import { useAction } from "./useAction";

export function useFinopsDrill() {
  return useAction(simulatePreemption);
}
