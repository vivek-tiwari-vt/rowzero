import { simulatePreemption } from "@/lib/api/client";
import { useAction } from "./useAction";

export const useDrill = () => useAction(simulatePreemption);
