"""Request and response contracts of every /api/v1 endpoint (spec 6). Unknown keys are rejected."""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from app.schemas.automations import DecidedBy
from app.schemas.profile import (
    MAX_COLUMNS,
    MAX_LEVERS,
    Contract,
    ControllableLever,
    LeverValue,
    Name,
    SchemaProfile,
    SentRow,
    SentValue,
)
from app.schemas.record import ActivityOut
from app.schemas.workflows import WorkflowRunOut

MAX_SCORE_ROWS = 64
MAX_TABLE_ROWS = 100_000
# The rules of a business, in words. They go into every prompt about it.
MAX_POLICY_CHARS = 4000
PolicyText = Annotated[str, StringConstraints(min_length=1, max_length=MAX_POLICY_CHARS)]
Description = Annotated[str, StringConstraints(max_length=1000)]
ExecutionMode = Literal["shadow", "copilot", "autonomous"]
ExecutionStatus = Literal[
    "no_action",
    "no_viable_action",
    "shadow_logged",
    "awaiting_approval",
    "auto_executed",
    "approved",
    "declined",
]


class RescueAction(Contract):
    changes: dict[str, LeverValue]
    direct_cost_usd: float
    friction_rate: float
    p_safe_after: float = 0.0
    delta_p_safe: float = 0.0
    total_cost_usd: float = 0.0
    delta_ev_usd: float = 0.0


class TokenFactoryHealth(Contract):
    connected: bool
    base_url: str
    fast_model: str | None
    reasoning_model: str | None


class GpuWorkerHealth(Contract):
    connected: bool
    tier: str | None
    engine_used: str | None = None
    device_name: str | None = None
    vram_mb: float | None = None
    last_checkpoint_at: str | None = None
    checkpoint_store: str | None = None


class HealthResponse(Contract):
    status: Literal["ok", "degraded"]
    nebius_token_factory: TokenFactoryHealth
    gpu_worker: GpuWorkerHealth


class PolicyOut(Contract):
    version: int
    natural_language_rules: str
    target_column: str
    regression_column: str | None
    class_definitions: dict[str, str]
    safe_classes: list[str]
    risk_threshold: float
    ood_threshold: float
    execution_mode: ExecutionMode
    auto_approve_max_cost_usd: float


class WorkspaceSummary(Contract):
    slug: str
    name: str
    industry_template: str | None
    value_at_risk_column: str
    anchor_count: int
    execution_mode: ExecutionMode
    policy_version: int
    is_yours: bool
    is_stopped: bool
    # Every stored fix that waits for a person, however old.
    waiting: int
    # A demo business that everyone shares: its orders are made up, its checks are real.
    is_sample: bool


class AnchorOut(Contract):
    id: UUID
    row_payload: dict[str, Any]
    assigned_label: str
    operator_rationale: str | None
    source: str
    is_enabled: bool
    created_at: datetime


class DecisionOut(Contract):
    id: UUID
    workspace_slug: str
    external_row_id: str
    masked_payload: dict[str, Any]
    predicted_class: str
    class_probabilities: dict[str, float]
    p_safe: float
    quantile_forecast: dict[str, float] | None
    ood_score: float
    is_ood: bool
    value_at_risk_usd: float
    recommended_action: RescueAction | None
    alternative_actions: list[RescueAction]
    execution_status: ExecutionStatus
    executed_action: RescueAction | None
    gpu_latency_ms: float
    engine_used: str
    forensic_report: dict[str, Any] | None
    ground_truth_label: str | None
    evidence_image: str | None
    priced_fixes: list[RescueAction]
    decided_by: DecidedBy | None
    acted_at: datetime | None
    trace_id: str | None
    created_at: datetime


class DecisionPage(Contract):
    """Orders newest first. `total` counts all that match; `next` goes back as `after` for the older ones."""

    decisions: list[DecisionOut]
    total: int
    next: str | None


class StreamState(Contract):
    running: bool
    position: int
    total: int
    speed_ms: int


class WorkspaceKpis(Contract):
    """Toolbar totals over every stored decision of a workspace.

    `net_value_saved_usd` is the expected value (Delta-EV) of the actions marked executed, auto or approved.
    Nothing is sent to an outside system, so it is not money that was recovered.
    """

    rows_scored: int
    risky_rows: int
    actions_executed: int
    net_value_saved_usd: float


class WorkspaceDetail(Contract):
    slug: str
    name: str
    industry_template: str | None
    value_at_risk_column: str
    schema_profile: SchemaProfile
    controllable_levers: list[ControllableLever]
    policy: PolicyOut
    anchors: list[AnchorOut]
    recent_decisions: list[DecisionOut]
    stream: StreamState
    kpis: WorkspaceKpis


class WorkspaceCreate(Contract):
    slug: str = Field(pattern=r"^[a-z][a-z0-9_]{2,39}$")
    name: str = Field(min_length=1, max_length=80)
    target_column: Name
    regression_column: Name | None = None
    value_at_risk_column: Name
    natural_language_policy: PolicyText
    class_descriptions: dict[Name, Description] = Field(min_length=2, max_length=10)
    safe_classes: list[Name] = Field(min_length=1, max_length=10)
    column_descriptions: dict[Name, Description] = Field(default_factory=dict, max_length=MAX_COLUMNS)
    controllable_levers: list[ControllableLever] = Field(default_factory=list, max_length=MAX_LEVERS)
    rows: list[SentRow] | None = Field(default=None, max_length=MAX_TABLE_ROWS)
    database_uri: str | None = Field(default=None, max_length=500)


class WorkspaceCreated(Contract):
    workspace: WorkspaceSummary
    anchors_created: int
    validation_rows: int
    stream_rows: int
    rows_dropped: int


class LlmUsage(Contract):
    calls: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0


class VisionDraft(Contract):
    """What the vision model read off an uploaded image. A draft for the operator to edit, never applied as is."""

    description: str
    columns: dict[str, str]
    target_column: str | None
    class_descriptions: dict[str, str]
    sample_rows: list[dict[str, Any]]
    natural_language_policy: str
    model: str
    usage: LlmUsage


class IngestResponse(Contract):
    kind: Literal["table", "image"]
    schema_profile: SchemaProfile | None = None
    lever_candidates: list[str] = Field(default_factory=list)
    sample_rows: list[dict[str, Any]] = Field(default_factory=list)
    draft: VisionDraft | None = None


class AnchorUpdate(Contract):
    is_enabled: bool


class AnchorUpdated(Contract):
    anchor: AnchorOut
    anchor_count: int
    engine_used: str
    tier: str
    unobserved_classes: list[str]
    persisted: bool


class PolicyUpdate(Contract):
    natural_language_rules: PolicyText | None = None
    controllable_levers: list[ControllableLever] | None = Field(default=None, max_length=MAX_LEVERS)
    execution_mode: ExecutionMode | None = None
    risk_threshold: float | None = Field(default=None, gt=0, lt=1)
    ood_threshold: float | None = Field(default=None, gt=0, le=1)
    auto_approve_max_cost_usd: float | None = Field(default=None, ge=0)


class PolicyUpdated(Contract):
    policy: PolicyOut
    controllable_levers: list[ControllableLever]
    tier: str
    engine_used: str
    policy_predicates: list[str]
    policy_clauses_not_applied: list[str]
    unobserved_classes: list[str]
    checkpoint_ms: float
    persisted: bool


class ScoreRequest(Contract):
    rows: list[SentRow] = Field(min_length=1, max_length=MAX_SCORE_ROWS)


class Telemetry(Contract):
    gpu_inference_ms: float
    gpu_device_name: str
    gpu_vram_allocated_mb: float
    engine_used: str
    tier: str
    rows_scored: int
    unobserved_classes: list[str]


class ScoreResponse(Contract):
    decisions: list[DecisionOut]
    telemetry: Telemetry


class WhatIfRequest(Contract):
    row: SentRow
    overrides: dict[Name, SentValue] = Field(default_factory=dict, max_length=MAX_LEVERS)


class RowScore(Contract):
    predicted_class: str
    class_probabilities: dict[str, float]
    p_safe: float
    quantiles: dict[str, float] | None
    ood_score: float
    is_ood: bool
    is_risky: bool
    value_at_risk_usd: float


class WhatIfResponse(Contract):
    baseline: RowScore
    override: RescueAction | None
    override_blocked_by: list[str]
    recommended_action: RescueAction | None
    alternative_actions: list[RescueAction]
    sweep: list[RescueAction]
    candidates_scored: int
    telemetry: Telemetry


class StreamControl(Contract):
    action: Literal["start", "pause", "inject_anomaly_burst", "reset"]
    speed_ms: int = Field(default=900, ge=50, le=10_000)


class ApproveRequest(Contract):
    action_index: int = Field(default=0, ge=0, le=2)


class FeedbackRequest(Contract):
    corrected_label: Name
    rationale: str | None = Field(default=None, max_length=500)


class FeedbackResponse(Contract):
    """`applies`: the NVIDIA model reads its examples as it answers (now); a trained model waits for the next run."""

    applies: Literal["now", "next_run"] = "now"
    anchor_count: int
    anchor_source: Literal["confirm", "override"]
    f1_before: float | None
    f1_after: float | None
    validation_rows: int
    engine_used: str


class ActiveLearningLift(FeedbackResponse):
    decision_id: UUID


class StreamError(Contract):
    message: str


class LedgerQuery(Contract):
    query_hash: str
    metric_label: str
    sql: str
    columns: list[str]
    rows: list[list[Any]]
    truncated: bool
    elapsed_ms: float


class VerifiedMetric(Contract):
    label: str
    formatted_value: str
    query_hash: str
    sql: str
    columns: list[str]
    rows: list[list[Any]]


class RejectedMetric(Contract):
    label: str
    formatted_value: str
    query_hash: str
    reason: str


class ForensicBrief(Contract):
    headline: str
    root_cause_synthesis: str
    verified_metrics: list[VerifiedMetric]
    recommended_policy_refinement: str | None
    visual_evidence_note: str | None
    narrative_withheld: bool
    ungrounded_numbers: list[str]
    rejected_metrics: list[RejectedMetric]
    ledger: list[LedgerQuery]
    evidence_image: str | None
    model: str
    usage: LlmUsage


ArenaLane = Literal["cold_start_xgboost", "csv_prompt_llm", "rowzero_gpu"]


class ArenaRequest(Contract):
    anchor_count: int = Field(default=8, ge=4, le=32)
    test_rows: int = Field(default=100, ge=20, le=150)
    include_zero_day: bool = True


class ConfusionMatrix(Contract):
    """counts[i][j]: rows whose true class is labels[i] and predicted class is labels[j]. A final `other` label,
    present only when a prediction fell outside the classes, is a column with no row."""

    labels: list[str]
    counts: list[list[int]]


class LaneMetrics(Contract):
    lane: ArenaLane
    status: Literal["completed", "skipped"]
    detail: str
    rows: int = 0
    macro_f1: float | None = None
    ece: float | None = None
    p95_latency_ms: float | None = None
    cost_per_10k_usd: float | None = None
    exposure_caught_usd: float | None = None
    exposure_missed_usd: float | None = None
    false_alarms: int | None = None
    net_saved_usd: float | None = None
    tokens_per_decision: float | None = None
    confusion: ConfusionMatrix | None = None


class ArenaSummary(Contract):
    run_id: UUID
    anchor_count: int
    test_row_count: int
    zero_day_rows: int
    zero_day_start: int | None
    lanes: list[LaneMetrics]


class ArenaRunRecord(Contract):
    """A finished Arena run as stored. `lanes` is always cold_start_xgboost, csv_prompt_llm, rowzero_gpu."""

    run_id: UUID
    created_at: datetime
    anchor_count: int
    test_row_count: int
    lanes: list[LaneMetrics]


class ArenaProgress(Contract):
    """A lane's metrics over the test rows it has answered so far, computed like its final LaneMetrics."""

    lane: ArenaLane
    done: int
    total: int
    macro_f1: float
    net_saved_usd: float


class ArenaError(Contract):
    message: str


class PreemptionDrill(Contract):
    tier: str
    recovery_ms: float
    flush_ms: float
    restore_ms: float
    refit_ms: float
    bundles_restored: int
    anchors_restored: int
    zero_loss: bool
    checkpoint_store: str
    engine_used: str


STREAM_EVENTS: dict[str, type[Contract]] = {
    "stream_status": StreamState,
    "decision_created": DecisionOut,
    "decision_updated": DecisionOut,
    "finops_telemetry": Telemetry,
    "workspace_kpis": WorkspaceKpis,
    "active_learning_lift": ActiveLearningLift,
    "spot_failover_recovered": PreemptionDrill,
    "stream_error": StreamError,
    "activity_added": ActivityOut,
    "workflow_step": WorkflowRunOut,
}
ARENA_EVENTS: dict[str, type[Contract]] = {
    "arena_progress": ArenaProgress,
    "arena_summary": ArenaSummary,
    "arena_error": ArenaError,
}
