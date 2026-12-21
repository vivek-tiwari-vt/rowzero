import { createSseParser } from "../sse.ts";
import { ApiError } from "./errors.ts";
import { API_BASE } from "./url.ts";
import type {
  AnchorUpdated,
  ArenaEvent,
  ArenaEventMap,
  ArenaRequest,
  ArenaRunRecord,
  FeedbackRequest,
  FeedbackResponse,
  ForensicBrief,
  Health,
  IngestResponse,
  PolicyUpdate,
  PolicyUpdated,
  PreemptionDrill,
  ScoreResponse,
  StreamControl,
  StreamState,
  WhatIfRequest,
  WhatIfResponse,
  Decision,
  WorkspaceCreateConfig,
  WorkspaceCreated,
  WorkspaceDetail,
  WorkspaceSummary,
} from "./types.ts";

export { ApiError };

/** FastAPI sends `detail` as a string, or as a list of `{loc, msg}` for 422 validation errors. */
function readableDetail(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null || !("detail" in body)) return fallback;
  const { detail } = body;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((item: unknown) => {
      if (typeof item !== "object" || item === null) return String(item);
      const loc = "loc" in item && Array.isArray(item.loc) ? item.loc.filter((p) => p !== "body").join(".") : "";
      const msg = "msg" in item ? String(item.msg) : JSON.stringify(item);
      return loc ? `${loc}: ${msg}` : msg;
    });
    return parts.join("; ") || fallback;
  }
  return fallback;
}

async function failure(response: Response): Promise<ApiError> {
  const retry = Number(response.headers.get("Retry-After"));
  const text = await response.text().catch(() => "");
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const fallback = text.trim() || `${response.status} ${response.statusText}`.trim();
  return new ApiError(response.status, readableDetail(body, fallback), Number.isFinite(retry) && retry > 0 ? retry : null);
}

interface Options {
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  accept?: string;
}

async function open(method: string, path: string, options: Options = {}): Promise<Response> {
  const headers: Record<string, string> = { Accept: options.accept ?? "application/json" };
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: options.form ?? (options.json === undefined ? undefined : JSON.stringify(options.json)),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, `Cannot reach the API at ${API_BASE}. Is it running?`);
  }
  if (!response.ok) throw await failure(response);
  return response;
}

async function call<T>(method: string, path: string, options?: Options): Promise<T> {
  const response = await open(method, path, options);
  return (await response.json()) as T;
}

const seg = encodeURIComponent;

export const getHealth = (signal?: AbortSignal) => call<Health>("GET", "/health", { signal });
export const listWorkspaces = (signal?: AbortSignal) => call<WorkspaceSummary[]>("GET", "/workspaces", { signal });
export const getWorkspace = (slug: string, signal?: AbortSignal) =>
  call<WorkspaceDetail>("GET", `/workspaces/${seg(slug)}`, { signal });

/** With a `file` the config goes as multipart (`config` JSON + `file`); without one the rows travel inside the JSON. */
export function createWorkspace(config: WorkspaceCreateConfig, file?: File) {
  if (!file) return call<WorkspaceCreated>("POST", "/workspaces", { json: config });
  const form = new FormData();
  form.append("config", JSON.stringify({ ...config, rows: undefined }));
  form.append("file", file);
  return call<WorkspaceCreated>("POST", "/workspaces", { form });
}

/** `slug` is only the name the new workspace will get; nothing is stored. */
export function ingestFile(slug: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  return call<IngestResponse>("POST", `/workspaces/${seg(slug)}/ingest`, { form });
}

/** A file the API serves under /assets (a connect sample), fetched so it can be posted to ingest like an upload. */
export async function fetchAssetFile(path: string): Promise<File> {
  const response = await open("GET", `/assets/${path.replace(/^\/+/, "")}`, { accept: "image/*" });
  return new File([await response.blob()], path.slice(path.lastIndexOf("/") + 1), { type: response.headers.get("Content-Type") ?? "" });
}

export const updatePolicy = (slug: string, body: PolicyUpdate) =>
  call<PolicyUpdated>("PUT", `/workspaces/${seg(slug)}/policy`, { json: body });

export const toggleAnchor = (slug: string, anchorId: string, isEnabled: boolean) =>
  call<AnchorUpdated>("PATCH", `/workspaces/${seg(slug)}/anchors/${seg(anchorId)}`, {
    json: { is_enabled: isEnabled },
  });

export const scoreRows = (slug: string, rows: Record<string, unknown>[]) =>
  call<ScoreResponse>("POST", `/workspaces/${seg(slug)}/score`, { json: { rows } });

export const whatIf = (slug: string, body: WhatIfRequest) =>
  call<WhatIfResponse>("POST", `/workspaces/${seg(slug)}/what-if`, { json: body });

export const controlStream = (slug: string, body: StreamControl) =>
  call<StreamState>("POST", `/workspaces/${seg(slug)}/stream/control`, { json: body });

export const approveDecision = (id: string, actionIndex = 0) =>
  call<Decision>("POST", `/decisions/${seg(id)}/approve`, { json: { action_index: actionIndex } });

export const submitFeedback = (id: string, body: FeedbackRequest) =>
  call<FeedbackResponse>("POST", `/decisions/${seg(id)}/feedback`, { json: body });

export const runForensics = (id: string) => call<ForensicBrief>("POST", `/decisions/${seg(id)}/forensics`);

export const simulatePreemption = () => call<PreemptionDrill>("POST", "/finops/simulate-preemption");

export const listArenaRuns = (slug: string, signal?: AbortSignal) => call<ArenaRunRecord[]>("GET", `/workspaces/${seg(slug)}/arena/runs`, { signal });

const ARENA_EVENTS: ReadonlySet<string> = new Set<keyof ArenaEventMap>(["arena_progress", "arena_summary", "arena_error"]);

/** Reads the POST SSE response chunk by chunk; resolves when the server closes the stream. */
export async function runArena(
  slug: string,
  body: ArenaRequest,
  onEvent: (event: ArenaEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await open("POST", `/workspaces/${seg(slug)}/arena/run`, {
    json: body,
    signal,
    accept: "text/event-stream",
  });
  if (!response.body) throw new ApiError(502, "The API returned no stream body.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = createSseParser();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    for (const message of parser.feed(value)) {
      if (!ARENA_EVENTS.has(message.event)) continue;
      let data: unknown;
      try {
        data = JSON.parse(message.data);
      } catch {
        throw new ApiError(502, `Malformed ${message.event} event from the API.`);
      }
      onEvent({ event: message.event, data } as ArenaEvent);
    }
  }
}
