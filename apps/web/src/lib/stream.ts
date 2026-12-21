import type {
  ActiveLearningLift,
  Decision,
  PreemptionDrill,
  StreamControl,
  StreamEvent,
  StreamState,
  Telemetry,
  WorkspaceKpis,
} from "./api/types.ts";

export const MAX_DECISIONS = 5000;

export const STREAM_EVENT_NAMES = [
  "stream_status",
  "decision_created",
  "finops_telemetry",
  "workspace_kpis",
  "active_learning_lift",
  "spot_failover_recovered",
  "stream_error",
] as const satisfies readonly StreamEvent["event"][];

/** Turns one SSE message into a typed event; null for an unknown name or unparseable JSON. */
export function parseStreamEvent(name: string, data: string): StreamEvent | null {
  if (!(STREAM_EVENT_NAMES as readonly string[]).includes(name)) return null;
  try {
    return { event: name, data: JSON.parse(data) } as StreamEvent;
  } catch {
    return null;
  }
}

export type Connection = "connecting" | "open" | "reconnecting";

export interface StreamViewState {
  connection: Connection;
  stream: StreamState | null;
  decisions: Decision[];
  telemetry: Telemetry | null;
  kpis: WorkspaceKpis | null;
  lift: ActiveLearningLift | null;
  failover: PreemptionDrill | null;
  error: string | null;
  /** Ids of the rows that arrived in the latest `decision_created` event: the grid marks them `data-fresh`. */
  fresh: readonly string[];
}

/** What the stream layer tells the notification layer. */
export type StreamSignal =
  | { type: "event"; event: StreamEvent }
  | { type: "connection"; connection: Connection }
  /** A control call the API accepted; `state` is its answer. */
  | { type: "control"; action: StreamControl["action"]; state: StreamState }
  /** The workspace changed: nothing known about the previous stream carries over. */
  | { type: "clear" };

export type StreamAction =
  | { type: "event"; event: StreamEvent }
  | { type: "connection"; connection: Connection }
  /** Decisions and KPIs loaded over REST (the workspace detail); live stream values win. */
  | { type: "seed"; decisions: Decision[]; kpis?: WorkspaceKpis | null }
  /** A decision changed by approve, feedback or forensics. */
  | { type: "replace"; decision: Decision }
  | { type: "clear" };

export const initialStreamState: StreamViewState = {
  connection: "connecting",
  stream: null,
  decisions: [],
  telemetry: null,
  kpis: null,
  lift: null,
  failover: null,
  error: null,
  fresh: [],
};

function upsert(decisions: Decision[], decision: Decision): Decision[] {
  const at = decisions.findIndex((d) => d.id === decision.id);
  if (at === -1) return [decision, ...decisions].slice(0, MAX_DECISIONS);
  const next = decisions.slice();
  next[at] = decision;
  return next;
}

function apply(state: StreamViewState, event: StreamEvent): StreamViewState {
  switch (event.event) {
    case "stream_status":
      // The server deletes a workspace's stored decisions on reset, so position 0 means the list is empty.
      return {
        ...state,
        stream: event.data,
        error: null,
        decisions: event.data.position === 0 ? [] : state.decisions,
      };
    case "decision_created":
      return { ...state, decisions: upsert(state.decisions, event.data), fresh: [event.data.id] };
    case "finops_telemetry":
      return { ...state, telemetry: event.data };
    case "workspace_kpis":
      return { ...state, kpis: event.data };
    case "active_learning_lift":
      return { ...state, lift: event.data };
    case "spot_failover_recovered":
      return { ...state, failover: event.data };
    case "stream_error":
      return { ...state, error: event.data.message };
  }
}

export function streamReducer(state: StreamViewState, action: StreamAction): StreamViewState {
  switch (action.type) {
    case "event":
      return apply(state, action.event);
    case "connection":
      return { ...state, connection: action.connection };
    case "seed": {
      const known = new Set(state.decisions.map((d) => d.id));
      const older = action.decisions.filter((d) => !known.has(d.id));
      return {
        ...state,
        decisions: [...state.decisions, ...older].slice(0, MAX_DECISIONS),
        kpis: state.kpis ?? action.kpis ?? null,
      };
    }
    case "replace":
      return { ...state, decisions: state.decisions.map((d) => (d.id === action.decision.id ? action.decision : d)) };
    case "clear":
      return initialStreamState;
  }
}
