import { getDecisionRun, getMessages, getWhy } from "@/lib/api/client";
import type { Decision } from "@/lib/api/types";
import { useLoad } from "./useLoad";

/** What is asked about one order, once, when it is opened. */
export const useWhy = (order: Decision) => useLoad(() => getWhy(order.workspace_slug, order.masked_payload), order.id);
export const useRun = (decisionId: string) => useLoad(() => getDecisionRun(decisionId), decisionId);
export const useMessages = (decisionId: string) => useLoad(() => getMessages(decisionId), decisionId);
