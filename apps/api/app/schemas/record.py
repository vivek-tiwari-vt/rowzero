"""The record of what happened: activity lines, notifications, timed steps and the health of each part."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from app.schemas.profile import Contract

ActivityKind = Literal[
    "order_checked",
    "approval_needed",
    "fix_started",
    "fix_approved",
    "fix_declined",
    "correction_learned",
    "delivery_sent",
    "delivery_failed",
    "delivery_not_connected",
    "delivery_not_sent",
    "page_found",
    "suggestion_refused",
    "automation_added",
    "automation_changed",
    "automation_removed",
    "limit_changed",
    "rules_changed",
    "example_switched",
    "stop_pressed",
    "stop_released",
    "app_switched",
    "replay_started",
    "replay_paused",
    "replay_reset",
    "business_added",
    "business_removed",
    "benchmark_run",
    "recovery_drill",
    "investigation_run",
    "screen_saved",
    "screen_written",
    "screen_deleted",
    "signed_up",
    "signed_in",
    "sign_in_failed",
    "signed_out",
    "password_changed",
    "invite_created",
    "member_joined",
    "member_removed",
    "role_changed",
    "profile_changed",
    "team_renamed",
    "invite_withdrawn",
    "part_down",
    "part_up",
    "workflow_changed",
    "workflow_started",
    "workflow_finished",
    "workflow_failed",
    "workflow_needs_you",
    "model_went_live",
    "model_refit_differs",
    "score_dropped",
    "own_ai_added",
    "own_ai_removed",
    "examples_added",
    "own_ai_opened",
    "own_ai_blocked",
    "gpu_started",
    "gpu_stopped",
    "gpu_limit_reached",
    "hub_connected",
    "hub_disconnected",
]
NOTIFY_KINDS: tuple[ActivityKind, ...] = (
    "approval_needed",
    "fix_started",
    "correction_learned",
    "delivery_failed",
    "limit_changed",
    "stop_pressed",
    "stop_released",
    "business_added",
    "benchmark_run",
    "recovery_drill",
    "sign_in_failed",
    "member_joined",
    "role_changed",
    "part_down",
    "part_up",
    "workflow_finished",
    "workflow_failed",
    "workflow_needs_you",
    "model_went_live",
    "score_dropped",
    "own_ai_opened",
    "own_ai_blocked",
    "gpu_started",
    "gpu_stopped",
    "gpu_limit_reached",
    "page_found",
)
StepName = Literal[
    "check_order",
    "hide_details",
    "load_rules",
    "ask_model",
    "model_compute",
    "price_fixes",
    "check_limits",
    "save",
    "send_to_app",
    "ai_call",
    "learn",
    "investigate",
    "benchmark",
    "write_screen",
    "workflow",
    "workflow_step",
    "api_request",
    "web_search",
]
Part = Literal["api", "database", "model", "ai", "apps", "storage"]
PartState = Literal["running", "slow", "down", "not_connected"]


class Actor(Contract):
    """`name` is given only to members of the same team; everyone else sees a guest or a member with no name."""

    kind: Literal["system", "guest", "member"]
    name: str | None = None
    is_you: bool = False


class ActivityOut(Contract):
    """`external_row_id` is the order's own id on lines about an order."""

    id: UUID
    created_at: datetime
    kind: ActivityKind
    actor: Actor
    workspace_slug: str | None
    decision_id: UUID | None
    external_row_id: str | None
    trace_id: str | None
    details: dict[str, Any]


class ActivityPage(Contract):
    items: list[ActivityOut]
    next_before: datetime | None


class NotificationList(Contract):
    items: list[ActivityOut]
    unread: int
    seen_at: datetime | None


class SpanOut(Contract):
    id: UUID
    parent_id: UUID | None
    name: StepName
    part: Part
    started_at: datetime
    duration_ms: float
    error: str | None
    attributes: dict[str, Any]


class RunSummary(Contract):
    trace_id: str
    name: StepName
    started_at: datetime
    duration_ms: float
    steps: int
    errors: int
    decision_id: UUID | None
    external_row_id: str | None
    workspace_slug: str | None
    workspace: str | None
    """The business's name."""
    method: str | None
    route: str | None
    """What an `api_request` run asked for, as the pattern of the address."""
    workflow: str | None
    """The kind of a `workflow` run."""


class FailedRun(RunSummary):
    """`failed_step` is the first step of the run that failed, `error` what it said."""

    failed_step: StepName
    error: str


class RunOut(RunSummary):
    spans: list[SpanOut]


class StepStat(Contract):
    name: StepName
    part: Part
    runs: int
    errors: int
    p50_ms: float
    p95_ms: float
    max_ms: float


class TimeBucket(Contract):
    at: datetime
    orders: int
    requests: int
    errors: int
    p50_ms: float | None
    p95_ms: float | None


class SpeedCell(Contract):
    """How many orders in a time bucket took between `from_ms` and `to_ms` (None is no upper end)."""

    at: datetime
    from_ms: float
    to_ms: float | None
    orders: int


class SpeedBin(Contract):
    """How many orders of the whole stretch took between `from_ms` and `to_ms` (None is no upper end)."""

    from_ms: float
    to_ms: float | None
    orders: int


class AiUse(Contract):
    """One model's calls. `cost_usd` is None when the price per word is not configured."""

    model: str
    role: str
    calls: int
    errors: int
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float | None


class UptimeBar(Contract):
    at: datetime
    samples: int
    running: int
    latency_ms: float | None


class PartOut(Contract):
    part: Part
    state: PartState
    detail: str
    latency_ms: float | None
    since: datetime | None
    uptime: list[UptimeBar]


class ObservabilityOverview(Contract):
    hours: int
    bucket_minutes: int
    orders: int
    requests: int
    errors: int
    buckets: list[TimeBucket]
    speed: list[SpeedCell]
    speed_bins: list[SpeedBin]
    """From the first to the last bin that holds an order, with one empty bin on each side."""
    steps: list[StepStat]
    """The steps of checking orders; those of other runs are not counted."""
    ai: list[AiUse]
    slowest: list[RunSummary]
    failed: list[FailedRun]
    """The newest runs that failed, at most 20."""
