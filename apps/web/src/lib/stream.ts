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
  WorkflowRun,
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
  "workflow_step",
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
  /** Orders known beyond that list: older pages, and one opened by a link. Answers change them too. */
  others: Decision[];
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
  /** This connection has sent its opening state. */
  greeted: boolean;
  /** How often the stored orders were deleted, and how often a lost connection came back: what was paged is asked again. */
  cleared: number;
  reconnects: number;
  /** Lines of the record that ring the bell and arrived while connected, newest first. */
  activity: ActivityLine[];
  /** Id of the newest line of any kind: screens that show the record reload on it. */
  latest: string;
  /** Workflow runs as last published, by id. */
  runs: Readonly<Record<string, WorkflowRun>>;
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
  /** Orders fetched one by one or in older pages. What is already known stays as it is. */
  | { type: "keep"; decisions: readonly Decision[] }
  | { type: "clear" };

export const initialStreamState: StreamViewState = {
  connection: "connecting",
  stream: null,
  decisions: [],
  others: [],
  telemetry: null,
  kpis: null,
  lift: null,
  failover: null,
  error: null,
  fresh: [],
  complete: false,
  missed: false,
  greeted: false,
  cleared: 0,
  reconnects: 0,
  activity: [],
  latest: "",
  runs: {},
};

function upsert(decisions: Decision[], decision: Decision): Decision[] {
  const at = decisions.findIndex((d) => d.id === decision.id);
  if (at === -1) return [decision, ...decisions].slice(0, MAX_DECISIONS);
  const next = decisions.slice();
  next[at] = decision;
  return next;
}

const swapped = (list: Decision[], decision: Decision) => list.map((d) => (d.id === decision.id ? decision : d));

const stillWaits = (d: Decision) => d.execution_status === "awaiting_approval";

function apply(state: StreamViewState, event: StreamEvent): StreamViewState {
  switch (event.event) {
    case "stream_status": {
      // The server deletes a workspace's stored decisions on reset and says position 0. A business that never played the
      // sample stands at 0 all along, so the state a connection opens with deletes nothing unless the replay had moved.
      const reset = event.data.position === 0 && (state.greeted || (state.stream?.position ?? 0) > 0);
      return {
        ...state,
        stream: event.data,
        error: null,
        greeted: true,
        ...(reset ? { decisions: [], others: [], complete: true, cleared: state.cleared + 1 } : null),
      };
    }
    case "decision_created":
      return { ...state, decisions: upsert(state.decisions, event.data), fresh: [event.data.id] };
    case "decision_updated":
      // Replaced by id, never added: an answer to an order that is not loaded brings no second line.
      return { ...state, decisions: swapped(state.decisions, event.data), others: swapped(state.others, event.data) };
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
    case "workflow_step":
      return { ...state, runs: { ...state.runs, [event.data.id]: event.data } };
    case "activity_added":
      if (ordersPutBack(event.data)) state = { ...state, decisions: [], others: [], complete: false, cleared: state.cleared + 1 };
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
        ? { ...state, connection: action.connection, complete: false, missed: true, greeted: false }
        : { ...state, connection: action.connection, reconnects: state.reconnects + (state.connection === "reconnecting" && action.connection === "open" ? 1 : 0) };
    case "seed": {
      const complete = action.decisions.length < RECENT_DECISIONS;
      const known = new Set((state.missed ? action.decisions : state.decisions).map((d) => d.id));
      const other = (state.missed ? state.decisions : action.decisions).filter((d) => !known.has(d.id));
      let decisions = [...state.decisions, ...other];
      let others = state.others;
      if (state.missed) {
        // What was read just now wins. Held orders stay around it: newer ones, and older ones it did not reach back to.
        const newest = action.decisions[0]?.created_at ?? "";
        const oldest = action.decisions.at(-1)?.created_at ?? "";
        const before = complete ? [] : other.filter((d) => d.created_at < oldest);
        decisions = [...other.filter((d) => d.created_at >= newest), ...action.decisions, ...before.filter((d) => !stillWaits(d))];
        // One of those that waited may have been answered meanwhile: it is listed again only if a page says so.
        others = [...others, ...before.filter((d) => stillWaits(d) && !state.others.some((o) => o.id === d.id))];
      }
      return { ...state, decisions: decisions.slice(0, MAX_DECISIONS), others, kpis: state.kpis ?? action.kpis ?? null, complete, missed: false };
    }
    case "replace":
      return { ...state, decisions: swapped(state.decisions, action.decision), others: swapped(state.others, action.decision) };
    case "keep": {
      const fetched = new Map(action.decisions.map((d) => [d.id, d]));
      // What was fetched is newer, except that an answer is never undone: a page asked before it may arrive after it.
      const fresher = (held: Decision) => {
        const found = fetched.get(held.id);
        return found && (stillWaits(held) || !stillWaits(found)) ? found : held;
      };
      const known = new Set([...state.decisions, ...state.others].map((d) => d.id));
      return { ...state, decisions: state.decisions.map(fresher), others: [...state.others.map(fresher), ...action.decisions.filter((d) => !known.has(d.id))] };
    }
    case "clear":
      return initialStreamState;
  }
}

/** The replay was started again, or the demo put back as it was set up: some stored orders are gone, others wait again. */
const ordersPutBack = (line: ActivityLine): boolean => line.kind === "replay_reset" || (line.kind === "rules_changed" && line.details.restored === true);

/** Whether the orders have to be read again. */
export const staleOrders = (signal: StreamSignal): boolean => signal.type === "event" && signal.event.event === "activity_added" && ordersPutBack(signal.event.data);

/** Whether how many wait may have changed; `WorkspaceSummary.waiting` is then asked for again. */
export const staleWaiting = (signal: StreamSignal): boolean =>
  staleOrders(signal) || (signal.type === "event" && (signal.event.event === "decision_created" || signal.event.event === "decision_updated"));

/** Whether the businesses, and with them the stop switch, have to be asked for again. */
export const staleBusinesses = (signal: StreamSignal): boolean =>
  signal.type === "connection"
    ? signal.connection === "open"
    : signal.type === "event" && signal.event.event === "activity_added" && (signal.event.data.kind === "stop_pressed" || signal.event.data.kind === "stop_released");
