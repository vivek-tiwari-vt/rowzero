import type { components } from "./schema";

type Schemas = components["schemas"];

export type Health = Schemas["HealthResponse"];
export type WorkspaceSummary = Schemas["WorkspaceSummary"];
export type WorkspaceDetail = Schemas["WorkspaceDetail"];
export type WorkspaceCreated = Schemas["WorkspaceCreated"];
export type Policy = Schemas["PolicyOut"];
export type PolicyUpdate = Schemas["PolicyUpdate"];
export type PolicyUpdated = Schemas["PolicyUpdated"];
export type Anchor = Schemas["AnchorOut"];
export type AnchorUpdated = Schemas["AnchorUpdated"];
export type Decision = Schemas["DecisionOut"];
export type DecisionPage = Schemas["DecisionPage"];
export type RescueAction = Schemas["RescueAction"];
export type RowScore = Schemas["RowScore"];
export type ScoreResponse = Schemas["ScoreResponse"];
export type WhatIfRequest = Schemas["WhatIfRequest"];
export type WhatIfResponse = Schemas["WhatIfResponse"];
export type Telemetry = Schemas["Telemetry"];
export type StreamState = Schemas["StreamState"];
export type StreamControl = Schemas["StreamControl"];
export type FeedbackRequest = Schemas["FeedbackRequest"];
export type FeedbackResponse = Schemas["FeedbackResponse"];
export type ForensicBrief = Schemas["ForensicBrief"];
export type VerifiedMetric = Schemas["VerifiedMetric"];
export type LedgerQuery = Schemas["LedgerQuery"];
export type IngestResponse = Schemas["IngestResponse"];
export type VisionDraft = Schemas["VisionDraft"];
export type SchemaProfile = Schemas["SchemaProfile"];
export type ColumnProfile = Schemas["ColumnProfile"];
export type Lever = Schemas["ControllableLever"];
export type LeverOption = Schemas["LeverOption"];
export type ArenaRequest = Schemas["ArenaRequest"];
/** The API always sends every lane field, null when unmeasured; the generated type marks the nullable ones optional. */
export type LaneMetrics = Required<Schemas["LaneMetrics"]>;
export type ArenaSummary = Omit<Schemas["ArenaSummary"], "lanes"> & { lanes: LaneMetrics[] };
export type ArenaRunRecord = Omit<Schemas["ArenaRunRecord"], "lanes"> & { lanes: LaneMetrics[] };
export type ArenaProgress = Schemas["ArenaProgress"];
export type PreemptionDrill = Schemas["PreemptionDrill"];
export type ActiveLearningLift = Schemas["ActiveLearningLift"];
export type WorkspaceKpis = Schemas["WorkspaceKpis"];
export type ExecutionMode = Policy["execution_mode"];
export type Me = Schemas["Me"];
export type Role = Schemas["InviteCreate"]["role"];
export type Permission = Me["can"][number];
export type Team = Schemas["TeamOut"];
export type InviteCreated = Schemas["InviteCreated"];
export type InvitePreview = Schemas["InvitePreview"];
export type Session = Schemas["SessionOut"];
export type ActivityLine = Schemas["ActivityOut"];
export type ActivityKind = ActivityLine["kind"];
export type NotificationList = Schemas["NotificationList"];
export type Part = Schemas["PartOut"];
export type WorkflowRun = Schemas["WorkflowRunOut"];
export type Insights = Schemas["Insights"];
export type Why = Schemas["Why"];
export type Models = Schemas["ModelsOut"];
export type JobBoard = Schemas["JobBoard"];
export type Model = Schemas["ModelOut"];
export type WorkshopData = Schemas["DataOut"];
export type DataVersion = Schemas["DataVersionOut"];
export type FixPlan = Schemas["FixPlan"];
export type Prediction = Schemas["PredictOut"];
export type GoLive = Schemas["GoLive"];
export type Message = Schemas["Message"];
export type Run = Schemas["RunOut"];
export type AutomationRule = Schemas["AutomationOut"];
export type AutomationCreate = Schemas["AutomationCreate"];
export type AutomationUpdate = Schemas["AutomationUpdate"];
export type AutomationTry = Schemas["AutomationTry"];
export type AutomationPreview = Schemas["AutomationPreview"];
export type Condition = Schemas["Condition"];
export type Workflow = Schemas["WorkflowOut"];
export type WorkflowUpdate = Schemas["WorkflowUpdate"];
export type WorkflowSettings = Schemas["WorkflowSettings"];
export type WorkflowStep = WorkflowRun["steps"][number];
export type OrderPoint = Insights["points"][number];
export type ActivityPage = Schemas["ActivityPage"];
export type Observability = Schemas["ObservabilityOverview"];
export type ConnectedApp = Schemas["AppOut"];
export type Delivery = Schemas["DeliveryOut"];
export type PracticeOrder = Schemas["PracticeOrderOut"];

/** Event name -> payload, for GET /workspaces/{slug}/stream (openapi `x-sse-events`). */
export interface StreamEventMap {
  stream_status: StreamState;
  decision_created: Decision;
  finops_telemetry: Telemetry;
  workspace_kpis: WorkspaceKpis;
  active_learning_lift: ActiveLearningLift;
  spot_failover_recovered: PreemptionDrill;
  stream_error: Schemas["StreamError"];
  activity_added: ActivityLine;
  decision_updated: Decision;
  workflow_step: WorkflowRun;
}
export type StreamEvent = { [K in keyof StreamEventMap]: { event: K; data: StreamEventMap[K] } }[keyof StreamEventMap];

/** Event name -> payload, for POST /workspaces/{slug}/arena/run. */
export interface ArenaEventMap {
  arena_progress: ArenaProgress;
  arena_summary: ArenaSummary;
  arena_error: Schemas["ArenaError"];
}
export type ArenaEvent = { [K in keyof ArenaEventMap]: { event: K; data: ArenaEventMap[K] } }[keyof ArenaEventMap];

/**
 * Body of POST /workspaces. The API's OpenAPI document does not publish this request model
 * (the route reads the body by hand), so it mirrors `WorkspaceCreate` in apps/api/app/schemas/api.py.
 */
export interface WorkspaceCreateConfig {
  slug: string;
  name: string;
  target_column: string;
  regression_column?: string | null;
  value_at_risk_column: string;
  natural_language_policy: string;
  class_descriptions: Record<string, string>;
  safe_classes: string[];
  column_descriptions?: Record<string, string>;
  controllable_levers?: Lever[];
  rows?: Record<string, unknown>[];
}

// Train your own AI
export type OwnAiSummary = Schemas["OwnAiSummary"];
export type OwnAiOut = Schemas["OwnAiOut"];
export type OwnAiCreate = Schemas["OwnAiCreate"];
export type OwnModelOut = Schemas["OwnModelOut"];
export type OwnExam = Schemas["OwnExam"];
export type Example = Schemas["Example"];
export type ExamplePage = Schemas["ExamplePage"];
export type ExampleChange = Schemas["ExampleChange"];
export type Gather = Schemas["Gather"];
export type HubModel = Schemas["HubModel"];
export type HubDataset = Schemas["HubDataset"];
export type TrainChoices = Schemas["TrainChoices"];
export type Estimate = Schemas["Estimate"];
export type GpuChoice = Schemas["GpuChoice"];
export type RefereeReport = Schemas["RefereeReport"];
export type CheckResult = Schemas["CheckResult"];
export type ClaimVerdict = Schemas["ClaimVerdict"];
export type OwnLiveOut = Schemas["OwnLiveOut"];
export type OwnAiCard = Schemas["OwnAiCard"];
export type ExamAnswer = Schemas["ExamAnswer"];
export type AskOut = Schemas["AskOut"];
export type Thumbs = Schemas["Thumbs"];
export type Spending = Schemas["Spending"];
export type HubAccountOut = Schemas["HubAccountOut"];
export type Credit = Schemas["Credit"];

// What the web search found
export type NewsFind = Schemas["FindOut"];
export type Lookup = Schemas["LookupOut"];

// Ask for a screen
export type ScreenOut = Schemas["ScreenOut"];
export type ScreenCreate = Schemas["ScreenCreate"];
export type QueryResult = Schemas["QueryResult"];
