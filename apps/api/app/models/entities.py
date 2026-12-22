import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

EXECUTION_MODES = ("shadow", "copilot", "autonomous")
EXECUTION_STATUSES = (
    "no_action",
    "no_viable_action",
    "shadow_logged",
    "awaiting_approval",
    "auto_executed",
    "approved",
    "declined",
)
ROLES = ("admin", "approver", "viewer")
AUTOMATION_OUTCOMES = ("start_fix", "ask_person", "note_only")
DELIVERY_STATUSES = ("waiting", "sent", "failed", "unsure", "not_connected", "not_sent")
ACTOR_KINDS = ("system", "guest", "member")
SCREEN_SOURCES = ("example", "built", "generated")
JOBS = ("problem", "amount", "new_kind", "column")
MODEL_STATUSES = ("tested", "live", "past")
WORKFLOW_KINDS = ("improve_models", "clear_queue", "health_round", "train_own_ai")
RUN_STATUSES = ("running", "needs_you", "done", "failed", "stopped")
OWN_AI_KINDS = ("sort", "write")
WAYS = ("simple", "instructions", "trained")
EXAMPLE_SOURCES = ("typed", "orders", "hugging_face", "web", "made_up", "correction")
EXAMPLE_PARTS = ("learn", "tune", "exam")
EXAMPLE_STATES = ("kept", "flagged", "removed")
OWN_MODEL_STATUSES = ("training", "tested", "blocked", "live", "past", "failed")
RENTAL_KINDS = ("job", "endpoint")
ANCHOR_SOURCES = ("seed", "confirm", "override", "upload")
ROW_SPLITS = ("validation", "stream", "holdout")

Json = JSON().with_variant(JSONB(), "postgresql")


def one_of(column: str, values: tuple[str, ...]) -> CheckConstraint:
    allowed = ", ".join(f"'{value}'" for value in values)
    return CheckConstraint(f"{column} IN ({allowed})", name=f"{column}_allowed")


class Base(DeclarativeBase):
    type_annotation_map = {
        dict[str, Any]: Json,
        list[Any]: Json,
        str: Text,
        datetime: DateTime(timezone=True),
    }


class Row(Base):
    __abstract__ = True

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Set here too: SQLite's own default has no fraction, and compares as text before the same time with one.
    created_at: Mapped[datetime] = mapped_column(default=lambda: datetime.now(UTC), server_default=func.now())


class Team(Row):
    """`can_rent` lets a team spend the owner's GPU money. Only the owner sets it, on the server."""

    __tablename__ = "teams"

    name: Mapped[str]
    is_demo: Mapped[bool] = mapped_column(default=False)
    can_rent: Mapped[bool] = mapped_column(default=False)


class User(Row):
    __tablename__ = "users"
    __table_args__ = (one_of("role", ROLES),)

    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id"), index=True)
    email: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    password_hash: Mapped[str | None]
    role: Mapped[str]
    notifications_seen_at: Mapped[datetime | None]
    muted_kinds: Mapped[list[Any]] = mapped_column(default=list)


class SignInSession(Row):
    """A signed-in browser. Only the SHA-256 of its cookie is stored."""

    __tablename__ = "sign_in_sessions"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(unique=True)
    device: Mapped[str]
    last_seen_at: Mapped[datetime]
    expires_at: Mapped[datetime]


class Invite(Row):
    __tablename__ = "invites"
    __table_args__ = (one_of("role", ROLES),)

    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id"), index=True)
    role: Mapped[str]
    token_hash: Mapped[str] = mapped_column(unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]


class Workspace(Row):
    """A business. With no owner it is a public demo; otherwise only its team, or the browser that added it, sees it."""

    __tablename__ = "workspaces"

    slug: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    industry_template: Mapped[str | None]
    value_at_risk_column: Mapped[str]
    schema_profile: Mapped[dict[str, Any]]
    controllable_levers: Mapped[list[Any]]
    owner_team_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("teams.id"), index=True)
    owner_guest_hash: Mapped[str | None] = mapped_column(index=True)
    is_stopped: Mapped[bool] = mapped_column(default=False)


class GuestVisit(Row):
    """When a guest last opened a business of their own: one nobody opens or changes is removed."""

    __tablename__ = "guest_visits"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), unique=True)
    seen_at: Mapped[datetime]


class Policy(Row):
    __tablename__ = "policies"
    __table_args__ = (
        UniqueConstraint("workspace_id", "version"),
        one_of("execution_mode", EXECUTION_MODES),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    version: Mapped[int]
    natural_language_rules: Mapped[str]
    target_column: Mapped[str]
    regression_column: Mapped[str | None]
    class_definitions: Mapped[dict[str, Any]]
    safe_classes: Mapped[list[Any]]
    risk_threshold: Mapped[float] = mapped_column(default=0.45)
    ood_threshold: Mapped[float] = mapped_column(default=0.78)
    execution_mode: Mapped[str] = mapped_column(default="copilot")
    auto_approve_max_cost_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("25"))
    is_active: Mapped[bool] = mapped_column(default=True)


class AnchorRow(Row):
    __tablename__ = "anchor_rows"
    __table_args__ = (one_of("source", ANCHOR_SOURCES),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    row_payload: Mapped[dict[str, Any]]
    assigned_label: Mapped[str]
    operator_rationale: Mapped[str | None]
    source: Mapped[str]
    is_enabled: Mapped[bool] = mapped_column(default=True)


class WorkspaceRow(Row):
    """A row of a workspace that is not an anchor: PII-masked features, with the outcome kept apart."""

    __tablename__ = "workspace_rows"
    __table_args__ = (UniqueConstraint("workspace_id", "split", "position"), one_of("split", ROW_SPLITS))

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    split: Mapped[str]
    position: Mapped[int]
    external_row_id: Mapped[str]
    masked_payload: Mapped[dict[str, Any]]
    ground_truth_label: Mapped[str | None]
    ground_truth_amount: Mapped[float | None]
    """The policy's amount column, kept out of the payload like the label, so no model is shown it."""
    is_zero_day: Mapped[bool] = mapped_column(default=False)
    evidence_image: Mapped[str | None]


class StreamDecision(Row):
    __tablename__ = "stream_decisions"
    __table_args__ = (one_of("execution_status", EXECUTION_STATUSES),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    policy_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("policies.id"))
    external_row_id: Mapped[str]
    masked_payload: Mapped[dict[str, Any]]
    predicted_class: Mapped[str]
    class_probabilities: Mapped[dict[str, Any]]
    p_safe: Mapped[float]
    quantile_forecast: Mapped[dict[str, Any] | None]
    ood_score: Mapped[float]
    is_ood: Mapped[bool]
    value_at_risk_usd: Mapped[float]
    recommended_action: Mapped[dict[str, Any] | None]
    alternative_actions: Mapped[list[Any]]
    execution_status: Mapped[str]
    gpu_latency_ms: Mapped[float]
    engine_used: Mapped[str]
    forensic_report: Mapped[dict[str, Any] | None]
    ground_truth_label: Mapped[str | None]
    executed_action: Mapped[dict[str, Any] | None]
    evidence_image: Mapped[str | None]
    priced_fixes: Mapped[list[Any]] = mapped_column(default=list)
    decided_by: Mapped[dict[str, Any] | None]
    acted_at: Mapped[datetime | None]
    trace_id: Mapped[str | None] = mapped_column(index=True)


# The pages of a business's orders, newest first: all of them, and only those with one status.
Index(
    "ix_stream_decisions_newest",
    StreamDecision.workspace_id,
    StreamDecision.created_at.desc(),
    StreamDecision.id,
)
Index(
    "ix_stream_decisions_status_newest",
    StreamDecision.workspace_id,
    StreamDecision.execution_status,
    StreamDecision.created_at.desc(),
    StreamDecision.id,
)


class ArenaRun(Row):
    __tablename__ = "arena_runs"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    anchor_count: Mapped[int]
    test_row_count: Mapped[int]
    xgboost_metrics: Mapped[dict[str, Any]]
    csv_llm_metrics: Mapped[dict[str, Any]]
    rowzero_metrics: Mapped[dict[str, Any]]


class AutomationRule(Row):
    """When every condition holds for an order that has a fix, `outcome` decides what happens. Lowest position wins."""

    __tablename__ = "automation_rules"
    __table_args__ = (one_of("outcome", AUTOMATION_OUTCOMES),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    position: Mapped[int]
    is_enabled: Mapped[bool] = mapped_column(default=True)
    conditions: Mapped[list[Any]]
    outcome: Mapped[str]


class ConnectedApp(Row):
    """Whether a business sends its fixes to an app. No row means the app's default."""

    __tablename__ = "connected_apps"
    __table_args__ = (UniqueConstraint("workspace_id", "app"),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    app: Mapped[str]
    is_on: Mapped[bool]


class Delivery(Row):
    """One message to one app about one decision. The unique key is what makes a second click send nothing."""

    __tablename__ = "deliveries"
    __table_args__ = (UniqueConstraint("decision_id", "app"), one_of("status", DELIVERY_STATUSES))

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    decision_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stream_decisions.id"), index=True)
    app: Mapped[str]
    title: Mapped[str]
    body: Mapped[str]
    payload: Mapped[dict[str, Any]]
    status: Mapped[str] = mapped_column(default="waiting")
    attempts: Mapped[int] = mapped_column(default=0)
    last_error: Mapped[str | None]
    external_url: Mapped[str | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class PracticeOrder(Row):
    """The order system built into the demo: what an approved fix really changes when no outside app is connected."""

    __tablename__ = "practice_orders"
    __table_args__ = (UniqueConstraint("workspace_id", "external_row_id"),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    external_row_id: Mapped[str]
    changes: Mapped[dict[str, Any]]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Activity(Row):
    """The full record: one line for everything that was done, by whom. Lines are added and never edited."""

    __tablename__ = "activities"
    __table_args__ = (one_of("actor_kind", ACTOR_KINDS),)

    workspace_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workspaces.id"), index=True)
    team_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    decision_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    trace_id: Mapped[str | None]
    actor_kind: Mapped[str]
    user_id: Mapped[uuid.UUID | None]
    kind: Mapped[str] = mapped_column(index=True)
    details: Mapped[dict[str, Any]] = mapped_column(default=dict)
    # Stored, not joined: a reset removes the orders while their lines stay.
    external_row_id: Mapped[str | None]
    words: Mapped[str | None]


class Span(Row):
    """One timed step of a run. Every step of one order shares its trace_id; the root has no parent."""

    __tablename__ = "spans"
    __table_args__ = (Index("ix_spans_name_started_at", "name", "started_at"),)

    trace_id: Mapped[str] = mapped_column(index=True)
    parent_id: Mapped[uuid.UUID | None]
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    decision_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    name: Mapped[str]
    part: Mapped[str]
    started_at: Mapped[datetime] = mapped_column(index=True)
    duration_ms: Mapped[float]
    error: Mapped[str | None]
    attributes: Mapped[dict[str, Any]] = mapped_column(default=dict)


class DemoSeed(Row):
    """What `make demo-seed` left in a demo business: putting it back returns to this."""

    __tablename__ = "demo_seeds"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), unique=True)
    state: Mapped[dict[str, Any]]


class HealthSample(Row):
    __tablename__ = "health_samples"
    __table_args__ = (Index("ix_health_samples_part_created_at", "part", "created_at"),)

    part: Mapped[str]
    state: Mapped[str]
    latency_ms: Mapped[float | None]


class SavedScreen(Row):
    """A screen written in OpenUI Lang, kept for the team or the browser that saved it."""

    __tablename__ = "saved_screens"
    __table_args__ = (one_of("source", SCREEN_SOURCES),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    owner_team_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    owner_guest_hash: Mapped[str | None] = mapped_column(index=True)
    title: Mapped[str]
    question: Mapped[str]
    program: Mapped[str]
    source: Mapped[str]


class DataVersion(Row):
    """The exact rows a set of models learned from. Never changed after it is made."""

    __tablename__ = "data_versions"
    __table_args__ = (UniqueConstraint("workspace_id", "number"),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    number: Mapped[int]
    rows: Mapped[list[Any]]
    removed: Mapped[int]
    report: Mapped[dict[str, Any]]


class TrainedModel(Row):
    """A model is its data version, its recipe and a fixed seed; it is fitted again on start, so no file is unpickled."""

    __tablename__ = "trained_models"
    __table_args__ = (
        UniqueConstraint("workspace_id", "job", "target", "number"),
        one_of("job", JOBS),
        one_of("status", MODEL_STATUSES),
        Index(
            "uq_trained_models_live",
            "workspace_id",
            "job",
            "target",
            unique=True,
            sqlite_where=text("status = 'live'"),
            postgresql_where=text("status = 'live'"),
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    data_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("data_versions.id"))
    job: Mapped[str]
    target: Mapped[str]
    number: Mapped[int]
    family: Mapped[str]
    recipe: Mapped[dict[str, Any]]
    uses_made_up: Mapped[bool]
    status: Mapped[str] = mapped_column(default="tested")
    results: Mapped[dict[str, Any]]
    fingerprint: Mapped[str]
    went_live_at: Mapped[datetime | None]


class Workflow(Row):
    __tablename__ = "workflows"
    __table_args__ = (UniqueConstraint("workspace_id", "kind"), one_of("kind", WORKFLOW_KINDS))

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kind: Mapped[str]
    is_on: Mapped[bool]
    settings: Mapped[dict[str, Any]]


class WorkflowRun(Row):
    __tablename__ = "workflow_runs"
    __table_args__ = (one_of("kind", WORKFLOW_KINDS), one_of("status", RUN_STATUSES))

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kind: Mapped[str]
    trigger: Mapped[str]
    actor_kind: Mapped[str]
    user_id: Mapped[uuid.UUID | None]
    status: Mapped[str] = mapped_column(default="running")
    settings: Mapped[dict[str, Any]]
    steps: Mapped[list[Any]]
    finished_at: Mapped[datetime | None]
    trace_id: Mapped[str]
    own_ai_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("own_ais.id"), index=True)


class OwnAi(Row):
    """One small language model for one job. With no owner it is ready-made and everyone can look at it."""

    __tablename__ = "own_ais"
    __table_args__ = (one_of("kind", OWN_AI_KINDS),)

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    owner_team_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    owner_guest_hash: Mapped[str | None] = mapped_column(index=True)
    slug: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    kind: Mapped[str]
    goal: Mapped[str]
    answers: Mapped[list[Any]] = mapped_column(default=list)
    exam_seal: Mapped[str | None]
    is_open: Mapped[bool] = mapped_column(default=False)
    access_key_hash: Mapped[str | None]
    asked: Mapped[int] = mapped_column(default=0)
    thumbs_up: Mapped[int] = mapped_column(default=0)
    thumbs_down: Mapped[int] = mapped_column(default=0)


class OwnExample(Row):
    """A question and its right answer. `group_key` is shared by near copies, which never cross into the exam."""

    __tablename__ = "own_examples"
    __table_args__ = (
        one_of("source", EXAMPLE_SOURCES),
        one_of("part", EXAMPLE_PARTS),
        one_of("state", EXAMPLE_STATES),
    )

    own_ai_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("own_ais.id"), index=True)
    question: Mapped[str]
    answer: Mapped[str | None]
    source: Mapped[str]
    credit: Mapped[dict[str, Any] | None]
    part: Mapped[str | None]
    state: Mapped[str] = mapped_column(default="kept")
    found: Mapped[list[Any]] = mapped_column(default=list)
    suggestion: Mapped[str | None]
    group_key: Mapped[str | None]


class OwnModel(Row):
    """One attempt. `exam_answers` holds what it really answered, so its score can always be worked out again."""

    __tablename__ = "own_models"
    __table_args__ = (
        UniqueConstraint("own_ai_id", "number"),
        one_of("way", WAYS),
        one_of("status", OWN_MODEL_STATUSES),
    )

    own_ai_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("own_ais.id"), index=True)
    number: Mapped[int]
    way: Mapped[str]
    base: Mapped[str | None]
    recipe: Mapped[dict[str, Any]]
    status: Mapped[str]
    results: Mapped[dict[str, Any]] = mapped_column(default=dict)
    exam_answers: Mapped[list[Any]] = mapped_column(default=list)
    exam_seal: Mapped[str | None]
    referee: Mapped[dict[str, Any] | None]
    weights_path: Mapped[str | None]
    went_live_at: Mapped[datetime | None]
    error: Mapped[str | None]


class Rental(Row):
    """A machine at Nebius that costs money. Written before Nebius is asked, so a lost answer cannot lose a machine.

    The row outlives what it was rented for, because the money was spent: `own_ai_id`, `own_model_id` and `team_id`
    are plain ids without a foreign key, and `own_ai_name` keeps the name.
    """

    __tablename__ = "rentals"
    __table_args__ = (one_of("kind", RENTAL_KINDS),)

    own_ai_id: Mapped[uuid.UUID] = mapped_column(index=True)
    own_ai_name: Mapped[str]
    own_model_id: Mapped[uuid.UUID | None]
    team_id: Mapped[uuid.UUID] = mapped_column(index=True)
    kind: Mapped[str]
    name: Mapped[str] = mapped_column(unique=True)
    remote_id: Mapped[str | None]
    gpu: Mapped[str]
    usd_per_hour: Mapped[Decimal] = mapped_column(Numeric(12, 4))
    limit_usd: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    spent_usd: Mapped[Decimal] = mapped_column(Numeric(12, 4), default=Decimal("0"))
    state: Mapped[str]
    address: Mapped[str | None]
    used: Mapped[dict[str, Any]] = mapped_column(default=dict)
    started_at: Mapped[datetime | None]
    last_used_at: Mapped[datetime | None]
    stopped_at: Mapped[datetime | None]
    error: Mapped[str | None]


class HubAccount(Row):
    """A team's Hugging Face account. The token is stored encrypted and never sent back to a browser."""

    __tablename__ = "hub_accounts"

    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id"), unique=True)
    username: Mapped[str]
    sealed_token: Mapped[str]


class OutsideCall(Row):
    """One request to a paid or limited service, written before it is made. No business: a reset must not clear it."""

    __tablename__ = "outside_calls"
    __table_args__ = (Index("ix_outside_calls_app_created_at", "app", "created_at"),)

    app: Mapped[str]
    about: Mapped[str | None]  # for searches "kind:problem"
    ok: Mapped[bool | None]  # for searches: whether it was answered


class WebFind(Row):
    __tablename__ = "web_finds"
    __table_args__ = (UniqueConstraint("problem", "url"),)

    industry: Mapped[str]
    problem: Mapped[str]
    url: Mapped[str]
    site: Mapped[str]
    title: Mapped[str]
    quote: Mapped[str]
    published_at: Mapped[datetime | None]


class WebAnswer(Row):
    __tablename__ = "web_answers"
    __table_args__ = (
        UniqueConstraint("workspace_id", "find_id"),
        one_of("answer", ("accepted", "refused")),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    find_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("web_finds.id"))
    answer: Mapped[str]
