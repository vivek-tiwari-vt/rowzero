import { useCallback, useEffect, useReducer, useRef } from "react";
import { controlStream } from "@/lib/api/client";
import { streamUrl } from "@/lib/api/url";
import type { Decision, StreamControl, WorkspaceKpis } from "@/lib/api/types";
import { initialStreamState, parseStreamEvent, STREAM_EVENT_NAMES, streamReducer, type StreamSignal } from "@/lib/stream";
import { useAction } from "./useAction";

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
const DEFAULT_SPEED_MS = 900;

/**
 * One pending call at a time, since timers live in this file. A new call replaces the pending one (a debounce);
 * with `keep` the pending one stands and the new one is dropped (at most once per `ms`).
 */
export function useLater() {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      // Left set, every later `keep` call would think one is still pending.
      timer.current = undefined;
    },
    [],
  );
  return useCallback((ms: number, run: () => void, keep = false) => {
    if (keep && timer.current !== undefined) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      run();
    }, ms);
  }, []);
}

/**
 * Live feed of one workspace (SSE) folded into view state, plus the four stream controls.
 * `recent` and `initialKpis` come from the workspace detail and are merged in behind live values.
 * `onSignal` hears everything that happens on the stream, for the notification centre.
 * Its reconnect backoff and `useLater` are the only timers in the app.
 */
export function useWorkspaceStream(slug: string, recent?: Decision[], initialKpis?: WorkspaceKpis | null, onSignal?: (signal: StreamSignal) => void) {
  const [state, dispatch] = useReducer(streamReducer, initialStreamState);
  const control = useAction(controlStream);
  const { run } = control;
  const signal = useRef(onSignal);
  useEffect(() => {
    signal.current = onSignal;
  }, [onSignal]);

  useEffect(() => {
    dispatch({ type: "clear" });
    signal.current?.({ type: "clear" });
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const connect = () => {
      source = new EventSource(streamUrl(slug));
      source.onopen = () => {
        attempt = 0;
        dispatch({ type: "connection", connection: "open" });
        signal.current?.({ type: "connection", connection: "open" });
      };
      for (const name of STREAM_EVENT_NAMES) {
        source.addEventListener(name, (message) => {
          const event = parseStreamEvent(name, (message as MessageEvent<string>).data);
          if (!event) return;
          dispatch({ type: "event", event });
          signal.current?.({ type: "event", event });
        });
      }
      source.onerror = () => {
        dispatch({ type: "connection", connection: "reconnecting" });
        signal.current?.({ type: "connection", connection: "reconnecting" });
        // CLOSED means the browser gave up (e.g. the server answered with an error); CONNECTING means it retries itself.
        if (stopped || source?.readyState !== EventSource.CLOSED) return;
        source.close();
        const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 15000;
        attempt += 1;
        timer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      source?.close();
    };
  }, [slug]);

  useEffect(() => {
    if (recent) dispatch({ type: "seed", decisions: recent, kpis: initialKpis });
  }, [recent, initialKpis]);

  const send = useCallback(
    async (body: StreamControl) => {
      const next = await run(slug, body);
      if (next) {
        dispatch({ type: "event", event: { event: "stream_status", data: next } });
        signal.current?.({ type: "control", action: body.action, state: next });
      }
      return next;
    },
    [run, slug],
  );

  const keep = useCallback((decisions: readonly Decision[]) => dispatch({ type: "keep", decisions }), []);
  const speed = state.stream?.speed_ms ?? DEFAULT_SPEED_MS;

  return {
    state,
    keep,
    control: { pending: control.pending, error: control.error },
    // The server stores `speed_ms` on every control call, so each one repeats the current speed.
    start: (speedMs: number = speed) => send({ action: "start", speed_ms: speedMs }),
    pause: () => send({ action: "pause", speed_ms: speed }),
    burst: () => send({ action: "inject_anomaly_burst", speed_ms: speed }),
    reset: () => send({ action: "reset", speed_ms: speed }),
    replaceDecision: (decision: Decision) => dispatch({ type: "replace", decision }),
  };
}
