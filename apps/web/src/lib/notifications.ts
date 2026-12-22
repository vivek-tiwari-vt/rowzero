import type { ApiError } from "./api/errors.ts";
import type {
  ActiveLearningLift,
  Decision,
  Health,
  PreemptionDrill,
  StreamState,
  WorkspaceCreated,
} from "./api/types.ts";
import { integer, ms, usd, usdDelta } from "./format.ts";
import type { Connection, StreamSignal } from "./stream.ts";

export const MAX_NOTIFICATIONS = 50;
export const MAX_TOASTS = 3;
const MAX_SEEN_KEYS = 200;

export type NotificationKind = "risk" | "done" | "system";
export type NotificationTone = "warn" | "critical" | "safe" | "muted";
export type NotificationFilter = "all" | "risk" | "done" | "system";

export const FILTERS: readonly { value: NotificationFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "risk", label: "Risk" },
  { value: "done", label: "Done" },
  { value: "system", label: "System" },
];

/** Shows one decision: the panel and the toast run it through the row-selection state. */
export interface NotificationAction {
  label: string;
  slug: string;
  rowId: string;
}

export type GroupType = "review" | "auto";

/** Rows of one kind, summed into one notification while it is unread. */
export interface Group {
  type: GroupType;
  rows: number;
  usd: number;
}

export interface NotificationDraft {
  kind: NotificationKind;
  tone: NotificationTone;
  title: string;
  detail: string;
  action: NotificationAction | null;
  /** A draft whose key was already recorded this session is dropped: the once-per-session system states. */
  key?: string;
  group?: Group;
}

export interface Notification {
  id: number;
  kind: NotificationKind;
  tone: NotificationTone;
  title: string;
  detail: string;
  action: NotificationAction | null;
  group: Group | null;
  /** Epoch milliseconds of the latest row that joined it, or when it was raised. */
  at: number;
  read: boolean;
  /** Still on screen as a toast. Only `risk` and `done` ever are. */
  toast: boolean;
}

export interface NotificationState {
  /** Newest first. */
  items: Notification[];
  seen: string[];
  nextId: number;
}

export type NotificationChange =
  | { type: "add"; draft: NotificationDraft; at: number }
  | { type: "read"; filter: NotificationFilter }
  | { type: "dismissToast"; id: number };

export const initialNotifications: NotificationState = { items: [], seen: [], nextId: 1 };

export const matchesFilter = (item: Pick<Notification, "kind">, filter: NotificationFilter): boolean =>
  filter === "all" || item.kind === filter;

export const filterItems = (items: readonly Notification[], filter: NotificationFilter): Notification[] =>
  items.filter((item) => matchesFilter(item, filter));

export const unreadCount = (items: readonly Notification[]): number => items.filter((item) => !item.read).length;

export const visibleToasts = (items: readonly Notification[]): Notification[] => items.filter((item) => item.toast);

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** The words of a grouped notification, rebuilt every time a row joins it. */
export function groupText(group: Group): { title: string; detail: string } {
  const rows = integer(group.rows);
  if (group.type === "review") {
    return { title: `${rows} ${plural(group.rows, "row needs", "rows need")} review`, detail: `${usd(group.usd)} at risk` };
  }
  return {
    title: `${rows} ${plural(group.rows, "rescue", "rescues")} auto-executed`,
    detail: `${usdDelta(group.usd)} expected net value`,
  };
}

export function notificationReducer(state: NotificationState, action: NotificationChange): NotificationState {
  switch (action.type) {
    case "add": {
      const { draft, at } = action;
      if (draft.key && state.seen.includes(draft.key)) return state;
      const seen = draft.key ? [...state.seen, draft.key].slice(-MAX_SEEN_KEYS) : state.seen;

      const head = draft.group ? state.items.find((item) => item.group?.type === draft.group?.type) : undefined;
      if (draft.group && head?.group && !head.read) {
        const group = { ...head.group, rows: head.group.rows + draft.group.rows, usd: head.group.usd + draft.group.usd };
        const merged = { ...head, group, ...groupText(group), at };
        return { ...state, seen, items: state.items.map((item) => (item.id === head.id ? merged : item)) };
      }

      const item: Notification = {
        id: state.nextId,
        kind: draft.kind,
        tone: draft.tone,
        title: draft.title,
        detail: draft.detail,
        action: draft.action,
        group: draft.group ?? null,
        at,
        read: false,
        toast: draft.kind !== "system",
      };
      let toasts = 0;
      const items = [item, ...state.items]
        .slice(0, MAX_NOTIFICATIONS)
        .map((entry) => (entry.toast && ++toasts > MAX_TOASTS ? { ...entry, toast: false } : entry));
      return { items, seen, nextId: state.nextId + 1 };
    }
    case "read":
      return {
        ...state,
        items: state.items.map((item) => (!item.read && matchesFilter(item, action.filter) ? { ...item, read: true } : item)),
      };
    case "dismissToast":
      return { ...state, items: state.items.map((item) => (item.id === action.id && item.toast ? { ...item, toast: false } : item)) };
  }
}

const pad = (value: number) => String(value).padStart(2, "0");

/** `HH:MM:SS` in the visitor's own time zone. */
export function clock(at: number): string {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const SHOW_FIRST_ROW = "Show first row";

function grouped(group: Group, kind: NotificationKind, tone: NotificationTone, decision: Decision): NotificationDraft {
  return {
    kind,
    tone,
    ...groupText(group),
    action: { label: SHOW_FIRST_ROW, slug: decision.workspace_slug, rowId: decision.id },
    group,
  };
}

/** A decision from the stream: a row that needs review, or a rescue the policy executed. Other states say nothing. */
export function fromDecision(decision: Decision): NotificationDraft | null {
  if (decision.execution_status === "awaiting_approval") {
    return grouped({ type: "review", rows: 1, usd: decision.value_at_risk_usd }, "risk", "warn", decision);
  }
  if (decision.execution_status === "auto_executed") {
    return grouped({ type: "auto", rows: 1, usd: decision.executed_action?.delta_ev_usd ?? 0 }, "done", "safe", decision);
  }
  return null;
}

export function fromApproval(decision: Decision): NotificationDraft {
  const net = decision.executed_action ? `, ${usdDelta(decision.executed_action.delta_ev_usd)} net` : "";
  return { kind: "done", tone: "safe", title: "Action approved", detail: `${decision.external_row_id}${net}`, action: null };
}

export const fromPolicy = (version: number | string, elapsedMs: number): NotificationDraft => ({
  kind: "done",
  tone: "safe",
  title: "Policy deployed",
  detail: `Version ${version} in ${ms(elapsedMs)}`,
  action: null,
});

export const fromLevers = (elapsedMs: number): NotificationDraft => ({
  kind: "done",
  tone: "safe",
  title: "Lever costs saved",
  detail: `Saved in ${ms(elapsedMs)}`,
  action: null,
});

export const fromMode = (label: string): NotificationDraft => ({ kind: "done", tone: "safe", title: "Mode set", detail: label, action: null });

export const fromLaunch = (created: WorkspaceCreated): NotificationDraft => ({
  kind: "done",
  tone: "safe",
  title: "Workspace launched",
  detail: `${created.workspace.name} with ${integer(created.anchors_created)} anchors and ${integer(created.stream_rows)} stream rows`,
  action: null,
});

const f1 = (value: number) => value.toFixed(2);

export function fromLift(lift: ActiveLearningLift): NotificationDraft {
  const key = `lift:${lift.decision_id}:${lift.anchor_count}`;
  if (lift.f1_before === null || lift.f1_after === null) {
    return { kind: "done", tone: "safe", title: "Anchor taught", detail: `${integer(lift.anchor_count)} anchors now`, action: null, key };
  }
  const delta = lift.f1_after - lift.f1_before;
  const signed = `${delta < 0 ? "−" : "+"}${f1(Math.abs(delta))}`;
  return {
    kind: "done",
    tone: "safe",
    title: `Anchor taught, F1 ${signed}`,
    detail: `${f1(lift.f1_before)} → ${f1(lift.f1_after)} on ${integer(lift.validation_rows)} validation rows`,
    action: null,
    key,
  };
}

/** The same drill arrives as a stream event and as the answer to the visitor's own click; one key keeps it to one notification. */
export function fromDrill(drill: PreemptionDrill): NotificationDraft {
  return {
    kind: drill.zero_loss ? "done" : "risk",
    tone: drill.zero_loss ? "safe" : "warn",
    title: drill.zero_loss ? "Failover recovered" : "Failover recovered with data loss",
    detail: `${integer(drill.anchors_restored)} anchors and ${integer(drill.bundles_restored)} bundles restored in ${ms(drill.recovery_ms)}`,
    action: null,
    key: `drill:${drill.engine_used}:${drill.flush_ms}:${drill.restore_ms}:${drill.refit_ms}`,
  };
}

export const fromStreamError = (message: string): NotificationDraft => ({
  kind: "system",
  tone: "muted",
  title: "Stream error",
  detail: message,
  action: null,
});

export function fromHealth(health: Health): NotificationDraft | null {
  if (health.nebius_token_factory.connected) return null;
  return {
    kind: "system",
    tone: "muted",
    title: "Token Factory not connected",
    detail: "Forensics, the Arena LLM lane and the Connect image path are unavailable.",
    action: null,
    key: "system:token-factory",
  };
}

/** Only a failed network call (status 0) means the API cannot be reached; any other status is the API answering. */
export function fromApiError(error: Pick<ApiError, "status" | "detail">): NotificationDraft | null {
  if (error.status !== 0) return null;
  return { kind: "system", tone: "muted", title: "The API is not reachable", detail: error.detail, action: null, key: "system:api-unreachable" };
}

export interface StreamTrack {
  status: StreamState | null;
  connection: Connection;
  /** The connection has been open at least once, so a later loss is a reconnect and not a first attempt. */
  opened: boolean;
}

export const initialTrack: StreamTrack = { status: null, connection: "connecting", opened: false };

const finished = (state: StreamState) => state.total > 0 && state.position >= state.total;

/** Folds one stream signal into the tracker and returns the notifications it raises. */
export function streamNotices(track: StreamTrack, signal: StreamSignal): { track: StreamTrack; drafts: NotificationDraft[] } {
  switch (signal.type) {
    case "clear":
      return { track: initialTrack, drafts: [] };
    case "connection": {
      const next = { ...track, connection: signal.connection, opened: track.opened || signal.connection === "open" };
      if (signal.connection === "reconnecting" && track.connection === "open") {
        return {
          track: next,
          drafts: [{ kind: "system", tone: "muted", title: "Stream reconnecting", detail: "The live connection dropped; the browser is retrying.", action: null }],
        };
      }
      if (signal.connection === "open" && track.connection === "reconnecting" && track.opened) {
        return { track: next, drafts: [{ kind: "system", tone: "muted", title: "Stream reconnected", detail: "Rows are arriving again.", action: null }] };
      }
      return { track: next, drafts: [] };
    }
    case "control":
      if (signal.action !== "inject_anomaly_burst") return { track: { ...track, status: signal.state }, drafts: [] };
      return {
        track: { ...track, status: signal.state },
        drafts: [
          {
            kind: "risk",
            tone: "warn",
            title: "Drift burst injected",
            detail: `Stream at row ${integer(signal.state.position)} of ${integer(signal.state.total)}`,
            action: null,
          },
        ],
      };
    case "event": {
      const { event } = signal;
      switch (event.event) {
        case "decision_created": {
          const draft = fromDecision(event.data);
          return { track, drafts: draft ? [draft] : [] };
        }
        case "stream_status": {
          const done = track.status !== null && !finished(track.status) && finished(event.data);
          const drafts: NotificationDraft[] = done
            ? [{ kind: "done", tone: "safe", title: "Stream finished", detail: `${integer(event.data.position)} of ${integer(event.data.total)} rows streamed`, action: null }]
            : [];
          return { track: { ...track, status: event.data }, drafts };
        }
        case "active_learning_lift":
          return { track, drafts: [fromLift(event.data)] };
        case "spot_failover_recovered":
          return { track, drafts: [fromDrill(event.data)] };
        // The new frame reads the record itself (state/feed.tsx).
        case "activity_added":
          return { track, drafts: [] };
        case "stream_error":
          return { track, drafts: [fromStreamError(event.data.message)] };
        case "finops_telemetry":
        case "workspace_kpis":
        case "decision_updated":
          return { track, drafts: [] };
      }
    }
  }
}
