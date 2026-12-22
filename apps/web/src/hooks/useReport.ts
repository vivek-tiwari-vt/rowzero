import { useSyncExternalStore } from "react";
import { ApiError, listActivity, runForensics } from "@/lib/api/client";
import type { Decision, ForensicBrief } from "@/lib/api/types";
import { useLoad } from "./useLoad";

interface Writing {
  pending: boolean;
  error: ApiError | null;
  /** What was answered since the app was opened. The server does not send the order again, so it is kept here. */
  brief: ForensicBrief | null;
  /** How many reports were answered, so the screen can tell a new one from the old. */
  count: number;
}

const IDLE: Writing = { pending: false, error: null, brief: null, count: 0 };
/** Outside React, so an answer that comes after its order was left is still there on return. */
const orders = new Map<string, Writing>();
const listeners = new Set<() => void>();

function put(id: string, next: Writing) {
  orders.set(id, next);
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

async function write(id: string) {
  const held = orders.get(id) ?? IDLE;
  if (held.pending) return;
  put(id, { ...held, pending: true, error: null });
  try {
    put(id, { pending: false, error: null, brief: await runForensics(id), count: held.count + 1 });
  } catch (caught) {
    put(id, { ...held, pending: false, error: caught instanceof ApiError ? caught : new ApiError(0, String(caught)) });
  }
}

export function useReport(id: string) {
  const state = useSyncExternalStore(
    subscribe,
    () => orders.get(id) ?? IDLE,
    () => IDLE,
  );
  return { ...state, write: () => void write(id) };
}

/**
 * When the newest report on this order was written: the report does not say, the list of what happened does.
 * shortcut: only the business's 30 newest reports are looked through; an older one shows no time until the report carries it.
 */
export function useReportTime(order: Decision): string | null {
  const lines = useLoad(() => listActivity(order.workspace_slug, ["investigation_run"]), order.id);
  return lines.data?.items.find((line) => line.decision_id === order.id)?.created_at ?? null;
}
