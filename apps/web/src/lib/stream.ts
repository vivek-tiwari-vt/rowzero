import { capLines, NOTIFY_KINDS } from "./activity.ts";
import type {
  ActiveLearningLift,
  ActivityLine,
  Decision,
  PreemptionDrill,
  StreamControl,
  StreamEvent,
  StreamState,
  Telemetry,
  WorkspaceKpis,
} from "./api/types.ts";

export const MAX_DECISIONS = 5000;
const MAX_ACTIVITY = 50;
/** `RECENT_DECISIONS` of apps/api: a workspace detail holds no more than this many. */
const RECENT_DECISIONS = 50;

export const STREAM_EVENT_NAMES = [
  "stream_status",
  "decision_created",
  "finops_telemetry",
  "workspace_kpis",
  "active_learning_lift",
  "spot_failover_recovered",
  "stream_error",
  "activity_added",
  "decision_updated",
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
  /** True when `decisions` holds everything stored, so counting in it is right. */
  complete: boolean;
  /** The connection was lost and the orders have not been read again: what came in or changed meanwhile is missing. */
  missed: boolean;
  /** Lines of the record that ring the bell and arrived while connected, newest first. */
  activity: ActivityLine[];
  /** Id of the newest line of any kind: screens that show the record reload on it. */
  latest: string;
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
  complete: false,
  missed: false,
  activity: [],
  latest: "",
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
        complete: event.data.position === 0 || state.complete,
      };
    case "decision_created":
      return { ...state, decisions: upsert(state.decisions, event.data), fresh: [event.data.id] };
    case "decision_updated":
      // Replaced by id, never added: an answer to an order that is not loaded brings no second line.
      return { ...state, decisions: state.decisions.map((d) => (d.id === event.data.id ? event.data : d)) };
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
    case "activity_added":
      // Only lines that ring are kept: a busy stream of checked orders must not push them out.
      if (!(NOTIFY_KINDS as readonly string[]).includes(event.data.kind)) return { ...state, latest: event.data.id };
      // shortcut: errors are never dropped, so a long storm of them grows this list; bound it if one does.
      return { ...state, latest: event.data.id, activity: capLines([event.data, ...state.activity], MAX_ACTIVITY) };
  }
}

export function streamReducer(state: StreamViewState, action: StreamAction): StreamViewState {
  switch (action.type) {
    case "event":
      return apply(state, action.event);
    case "connection":
      // The server never sends again what was missed.
      return action.connection === "reconnecting"
        ? { ...state, connection: action.connection, complete: false, missed: true }
        : { ...state, connection: action.connection };
    case "seed": {
      const complete = action.decisions.length < RECENT_DECISIONS;
      const known = new Set((state.missed ? action.decisions : state.decisions).map((d) => d.id));
      const other = (state.missed ? state.decisions : action.decisions).filter((d) => !known.has(d.id));
      let decisions = [...state.decisions, ...other];
      if (state.missed) {
        // What was read just now wins. Held orders stay around it: newer ones, and older ones it did not reach back to.
        const newest = action.decisions[0]?.created_at ?? "";
        const oldest = action.decisions.at(-1)?.created_at ?? "";
        decisions = [...other.filter((d) => d.created_at >= newest), ...action.decisions, ...(complete ? [] : other.filter((d) => d.created_at < oldest))];
      }
      return { ...state, decisions: decisions.slice(0, MAX_DECISIONS), kpis: state.kpis ?? action.kpis ?? null, complete, missed: false };
    }
    case "replace":
      return { ...state, decisions: state.decisions.map((d) => (d.id === action.decision.id ? action.decision : d)) };
    case "clear":
      return initialStreamState;
  }
}

/** Whether how many wait may have changed; `WorkspaceSummary.waiting` is then asked for again. */
export const staleWaiting = (signal: StreamSignal): boolean =>
  signal.type === "event" && (signal.event.event === "decision_created" || signal.event.event === "decision_updated");

/** Whether the businesses, and with them the stop switch, have to be asked for again. */
export const staleBusinesses = (signal: StreamSignal): boolean =>
  signal.type === "connection"
    ? signal.connection === "open"
    : signal.type === "event" && signal.event.event === "activity_added" && (signal.event.data.kind === "stop_pressed" || signal.event.data.kind === "stop_released");
