import { createSseParser } from "../sse.ts";
import { ApiError, isUnreached } from "./errors.ts";
import { activityQuery, API_BASE } from "./url.ts";
import type {
  Lookup,
  NewsFind,
  AnchorUpdated,
  ArenaEvent,
  ArenaEventMap,
  ArenaRequest,
  ArenaRunRecord,
  FeedbackRequest,
  FeedbackResponse,
  ForensicBrief,
  Health,
  Insights,
  Message,
  Run,
  ActivityPage,
  Observability,
  ConnectedApp,
  Delivery,
  PracticeOrder,
  Why,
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
  DecisionPage,
  InviteCreated,
  InvitePreview,
  Me,
  NotificationList,
  Part,
  Role,
  Session,
  Team,
  WorkspaceCreateConfig,
  WorkspaceCreated,
  WorkspaceDetail,
  WorkspaceSummary,
  WorkflowRun,
  AutomationRule,
  AutomationCreate,
  AutomationUpdate,
  AutomationTry,
  AutomationPreview,
  Workflow,
  WorkflowUpdate,
  Models,
  WorkshopData,
  FixPlan,
  Prediction,
  GoLive,
  OwnAiSummary,
  OwnAiOut,
  OwnAiCreate,
  ExamplePage,
  ExampleChange,
  Gather,
  HubModel,
  HubDataset,
  TrainChoices,
  Estimate,
  ClaimVerdict,
  OwnLiveOut,
  OwnAiCard,
  ExamAnswer,
  AskOut,
  Thumbs,
  Spending,
  HubAccountOut,
  QueryResult,
  ScreenCreate,
  ScreenOut,
} from "./types.ts";

export { ApiError };

const UNREACHABLE = "Check your connection, then try again.";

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
  if (isUnreached(response.status, body)) return new ApiError(0, UNREACHABLE);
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
    throw new ApiError(0, UNREACHABLE);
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

/** A file this web app serves from `public/`, such as a sample table. */
export async function fetchPublicFile(path: string): Promise<File> {
  const response = await fetch(path);
  if (!response.ok) throw new ApiError(response.status, "The sample could not be loaded.");
  return new File([await response.blob()], path.slice(path.lastIndexOf("/") + 1), { type: "text/csv" });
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

export const declineDecision = (id: string) => call<Decision>("POST", `/decisions/${seg(id)}/decline`);

export const getDecision = (id: string, signal?: AbortSignal) => call<Decision>("GET", `/decisions/${seg(id)}`, { signal });
/** Newest first; `after` is the `next` of the page before. */
export const listDecisions = (slug: string, waiting: boolean, after: string | null) =>
  call<DecisionPage>("GET", `/workspaces/${seg(slug)}/decisions?waiting=${waiting}&limit=100${after ? `&after=${seg(after)}` : ""}`);

export const getMessages = (id: string, signal?: AbortSignal) => call<Message[]>("GET", `/decisions/${seg(id)}/messages`, { signal });

export const getDecisionRun = (id: string, signal?: AbortSignal) => call<Run>("GET", `/decisions/${seg(id)}/run`, { signal });

/** The newest orders that wait for a person, however old, and how many wait in all. */
export const listWaiting = (slug: string) => call<DecisionPage>("GET", `/workspaces/${seg(slug)}/decisions?waiting=true&limit=100`);

export const getInsights = (slug: string, signal?: AbortSignal) => call<Insights>("GET", `/workspaces/${seg(slug)}/insights`, { signal });

export const getWhy = (slug: string, row: Record<string, unknown>) => call<Why>("POST", `/workspaces/${seg(slug)}/why`, { json: { row } });

export const submitFeedback = (id: string, body: FeedbackRequest) =>
  call<FeedbackResponse>("POST", `/decisions/${seg(id)}/feedback`, { json: body });

export const runForensics = (id: string) => call<ForensicBrief>("POST", `/decisions/${seg(id)}/forensics`);

export const simulatePreemption = () => call<PreemptionDrill>("POST", "/finops/simulate-preemption");

export const listWorkflowRuns = (slug: string) => call<WorkflowRun[]>("GET", `/workspaces/${seg(slug)}/workflow-runs`);

export const getWorkflowRun = (id: string) => call<WorkflowRun>("GET", `/workflow-runs/${seg(id)}`);
export const listWorkflows = (slug: string) => call<Workflow[]>("GET", `/workspaces/${seg(slug)}/workflows`);
export const changeWorkflow = (slug: string, kind: string, body: WorkflowUpdate) => call<Workflow[]>("PUT", `/workspaces/${seg(slug)}/workflows/${seg(kind)}`, { json: body });
export const runWorkflow = (slug: string, kind: string, only: { job?: string; target?: string } = {}) => call<WorkflowRun>("POST", `/workspaces/${seg(slug)}/workflows/${seg(kind)}/run`, { json: only });
/** A cost question of an own AI also names the new limit that was seen. */
export const answerRun = (id: string, go: boolean, approved_limit_usd?: number) => call<WorkflowRun>("POST", `/workflow-runs/${seg(id)}/answer`, { json: { go, approved_limit_usd } });

// The model workshop
export const getModels = (slug: string) => call<Models>("GET", `/workspaces/${seg(slug)}/models`);
export const putModelLive = (slug: string, body: GoLive) => call<Models>("POST", `/workspaces/${seg(slug)}/models/live`, { json: body });
export const predictRow = (modelId: string, row: Record<string, unknown>) => call<Prediction>("POST", `/models/${seg(modelId)}/predict`, { json: { row } });
export const getWorkshopData = (slug: string) => call<WorkshopData>("GET", `/workspaces/${seg(slug)}/data`);
export const getFixPlan = (slug: string, budget_usd: number) => call<FixPlan>("POST", `/workspaces/${seg(slug)}/fix-plan`, { json: { budget_usd } });

// Automation rules
export const listAutomations = (slug: string) => call<AutomationRule[]>("GET", `/workspaces/${seg(slug)}/automations`);
export const addAutomation = (slug: string, body: AutomationCreate) => call<AutomationRule>("POST", `/workspaces/${seg(slug)}/automations`, { json: body });
export const changeAutomation = (id: string, body: AutomationUpdate) => call<AutomationRule>("PATCH", `/automations/${seg(id)}`, { json: body });
export const removeAutomation = async (id: string) => void (await open("DELETE", `/automations/${seg(id)}`));
export const orderAutomations = (slug: string, ids: string[]) => call<AutomationRule[]>("PUT", `/workspaces/${seg(slug)}/automations/order`, { json: { ids } });
export const tryAutomation = (slug: string, body: AutomationTry, signal?: AbortSignal) => call<AutomationPreview>("POST", `/workspaces/${seg(slug)}/automations/try`, { json: body, signal });

export const listArenaRuns = (slug: string, signal?: AbortSignal) => call<ArenaRunRecord[]>("GET", `/workspaces/${seg(slug)}/arena/runs`, { signal });

// Accounts and teams
export const getMe = (signal?: AbortSignal) => call<Me>("GET", "/me", { signal });
export const signUp = (body: { name: string; team_name: string; email: string; password: string }) => call<Me>("POST", "/auth/sign-up", { json: body });
export const signIn = (body: { email: string; password: string }) => call<Me>("POST", "/auth/sign-in", { json: body });
export const joinTeam = (body: { token: string; name: string; email: string; password: string }) => call<Me>("POST", "/auth/join", { json: body });
export const tryTeam = () => call<Me>("POST", "/auth/try-team");
export const switchMember = (memberId: string) => call<Me>("POST", "/auth/switch", { json: { member_id: memberId } });
export const signOut = () => call<Me>("POST", "/auth/sign-out");
export const updateProfile = (body: { name?: string; muted_kinds?: string[] }) => call<Me>("PATCH", "/me", { json: body });
export const changePassword = (body: { current_password: string; new_password: string }) => call<Me>("POST", "/me/password", { json: body });
export const deleteAccount = (password: string) => call<Me>("DELETE", "/me", { json: { password } });
export const listSessions = (signal?: AbortSignal) => call<Session[]>("GET", "/me/sessions", { signal });
export const endSession = (id: string) => call<Session[]>("DELETE", `/me/sessions/${seg(id)}`);
export const endOtherSessions = () => call<Session[]>("DELETE", "/me/sessions");
export const getTeam = (signal?: AbortSignal) => call<Team>("GET", "/team", { signal });
export const renameTeam = (name: string) => call<Team>("PATCH", "/team", { json: { name } });
export const createInvite = (role: Role) => call<InviteCreated>("POST", "/team/invites", { json: { role } });
export const withdrawInvite = (id: string) => call<Team>("DELETE", `/team/invites/${seg(id)}`);
export const changeRole = (memberId: string, role: Role) => call<Team>("PATCH", `/team/members/${seg(memberId)}`, { json: { role } });
export const removeMember = (memberId: string) => call<Team>("DELETE", `/team/members/${seg(memberId)}`);
export const getInvite = (token: string, signal?: AbortSignal) => call<InvitePreview>("GET", `/invites/${seg(token)}`, { signal });

// Notifications, parts and the stop switch
export const listNotifications = (since: string | null, signal?: AbortSignal) =>
  call<NotificationList>("GET", since ? `/notifications?since=${seg(since)}` : "/notifications", { signal });
export const markNotificationsSeen = () => call<NotificationList>("POST", "/notifications/seen");
export const listParts = (signal?: AbortSignal) => call<Part[]>("GET", "/parts", { signal });
/** docs/09 section 4; not in openapi.json yet. */
export const setStop = (slug: string, isStopped: boolean) => call<unknown>("PUT", `/workspaces/${seg(slug)}/stop`, { json: { is_stopped: isStopped } });

// Behind the scenes
export const listActivity = (workspace: string | null, kinds: readonly string[], before?: string, signal?: AbortSignal, q?: string) =>
  call<ActivityPage>("GET", `/activity${activityQuery(workspace, kinds, { limit: "30", ...(before ? { before } : {}), ...(q ? { q } : {}) })}`, { signal });
export const getObservability = (hours: number, workspace: string | null, signal?: AbortSignal) =>
  call<Observability>("GET", `/observability?hours=${hours}${workspace ? `&workspace=${seg(workspace)}` : ""}`, { signal });
export const getRun = (traceId: string, signal?: AbortSignal) => call<Run>("GET", `/runs/${seg(traceId)}`, { signal });

// Connected apps
export const listApps = (slug: string, signal?: AbortSignal) => call<ConnectedApp[]>("GET", `/workspaces/${seg(slug)}/apps`, { signal });
export const switchApp = (slug: string, app: string, isOn: boolean) => call<ConnectedApp>("PUT", `/workspaces/${seg(slug)}/apps/${seg(app)}`, { json: { is_on: isOn } });
export const listDeliveries = (slug: string, signal?: AbortSignal) => call<Delivery[]>("GET", `/workspaces/${seg(slug)}/deliveries`, { signal });
export const retryDelivery = (id: string) => call<Delivery>("POST", `/deliveries/${seg(id)}/retry`);
export const listPracticeOrders = (slug: string, signal?: AbortSignal) => call<PracticeOrder[]>("GET", `/workspaces/${seg(slug)}/practice-orders`, { signal });

// What the web search found
export const listNews = (slug: string, signal?: AbortSignal) => call<NewsFind[]>("GET", `/workspaces/${seg(slug)}/news`, { signal });
export const answerNews = (slug: string, id: string, answer: "accept" | "refuse") => call<NewsFind>("POST", `/workspaces/${seg(slug)}/news/${seg(id)}/${answer}`);
export const lookUp = (decisionId: string) => call<Lookup>("POST", `/decisions/${seg(decisionId)}/lookup`);

// Train your own AI
export const listOwnAi = (slug: string) => call<OwnAiSummary[]>("GET", `/workspaces/${seg(slug)}/own-ai`);
export const createOwnAi = (slug: string, body: OwnAiCreate) => call<OwnAiOut>("POST", `/workspaces/${seg(slug)}/own-ai`, { json: body });
export const getOwnAi = (id: string) => call<OwnAiOut>("GET", `/own-ai/${seg(id)}`);
export const copyOwnAi = (id: string) => call<OwnAiOut>("POST", `/own-ai/${seg(id)}/copy`);
export const removeOwnAi = async (id: string) => void (await open("DELETE", `/own-ai/${seg(id)}`));
export const listExamples = (id: string, offset: number, limit: number) => call<ExamplePage>("GET", `/own-ai/${seg(id)}/examples?offset=${offset}&limit=${limit}`);
export const listExamAnswers = (id: string, modelId: string, limit: number) => call<ExamAnswer[]>("GET", `/own-ai/${seg(id)}/exam?model_id=${seg(modelId)}&limit=${limit}`);
export const addExamples = (id: string, rows: { question: string; answer: string }[]) => call<ExamplePage>("POST", `/own-ai/${seg(id)}/examples`, { json: { rows } });
export const gatherExamples = (id: string, body: Partial<Gather> & Pick<Gather, "source">) => call<OwnAiOut>("POST", `/own-ai/${seg(id)}/gather`, { json: body });
export const changeExample = (id: string, body: ExampleChange) => call<ExamplePage>("PATCH", `/own-examples/${seg(id)}`, { json: body });
export const removeExample = async (id: string) => void (await open("DELETE", `/own-examples/${seg(id)}`));
export const estimateOwnAi = (id: string, body: TrainChoices) => call<Estimate>("POST", `/own-ai/${seg(id)}/estimate`, { json: body });
export const trainOwnAi = (id: string, body: TrainChoices & { approved_limit_usd: number; read_licence: boolean }) => call<WorkflowRun>("POST", `/own-ai/${seg(id)}/train`, { json: body });
export const openOwnAi = (id: string, model_id: string) => call<OwnLiveOut>("POST", `/own-ai/${seg(id)}/live`, { json: { model_id } });
export const sleepOwnAi = (id: string) => call<OwnAiOut>("POST", `/own-ai/${seg(id)}/sleep`);
export const wakeOwnAi = (id: string) => call<OwnAiOut>("POST", `/own-ai/${seg(id)}/wake`);
export const claimOwnModel = (modelId: string, text: string) => call<ClaimVerdict>("POST", `/own-models/${seg(modelId)}/claim`, { json: { text } });
export const getAiCard = (slug: string) => call<OwnAiCard>("GET", `/own-ai/${seg(slug)}/card`);
export const askAi = (slug: string, question: string) => call<AskOut>("POST", `/own-ai/${seg(slug)}/ask`, { json: { question } });
export const sendThumbs = async (slug: string, body: Thumbs) => void (await open("POST", `/own-ai/${seg(slug)}/thumbs`, { json: body }));
export const searchHubModels = (search: string) => call<HubModel[]>("GET", `/hub/models?search=${seg(search)}`);
export const readHubModel = (name: string) => call<HubModel>("GET", `/hub/models/${name.split("/").map(seg).join("/")}`);
export const searchHubDatasets = (search: string) => call<HubDataset[]>("GET", `/hub/datasets?search=${seg(search)}`);
export const readHubDataset = (name: string) => call<HubDataset>("GET", `/hub/datasets/${name.split("/").map(seg).join("/")}`);
export const getHubAccount = () => call<HubAccountOut>("GET", "/team/hugging-face");
export const connectHubAccount = (token: string) => call<HubAccountOut>("PUT", "/team/hugging-face", { json: { token } });
export const disconnectHubAccount = () => call<HubAccountOut>("DELETE", "/team/hugging-face");
export const getSpending = () => call<Spending>("GET", "/spending");
export const stopAllSpending = () => call<Spending>("POST", "/spending/stop-all");

// Ask for a screen
export const queryTool = (slug: string, tool: string, query: string) => call<QueryResult>("GET", `/workspaces/${seg(slug)}/query/${seg(tool)}${query}`);
export const listScreens = (slug: string, signal?: AbortSignal) => call<ScreenOut[]>("GET", `/workspaces/${seg(slug)}/screens`, { signal });
export const saveScreen = (slug: string, body: ScreenCreate) => call<ScreenOut>("POST", `/workspaces/${seg(slug)}/screens`, { json: body });
export const deleteScreen = async (id: string) => void (await open("DELETE", `/screens/${seg(id)}`));

/** Has a screen written: `onLine` gets each checked line as it comes. Resolves with the whole program. */
export async function writeScreen(slug: string, body: { question: string; program?: string }, onLine: (text: string) => void, signal: AbortSignal): Promise<string> {
  const response = await open("POST", `/workspaces/${seg(slug)}/screens/write`, { json: body, signal, accept: "text/event-stream" });
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  const parser = createSseParser();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
    if (done) throw new ApiError(0, "The connection ended before the screen was finished. Ask again.");
    for (const message of parser.feed(value)) {
      const data = JSON.parse(message.data) as { text?: string; program?: string; message?: string };
      if (message.event === "screen_delta") onLine(data.text ?? "");
      if (message.event === "screen_done") return data.program ?? "";
      if (message.event === "screen_error") throw new ApiError(502, data.message ?? "The screen could not be written.");
    }
  }
}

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
