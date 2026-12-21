import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Numeric, Text, UniqueConstraint, func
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
)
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
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Workspace(Row):
    __tablename__ = "workspaces"

    slug: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    industry_template: Mapped[str | None]
    value_at_risk_column: Mapped[str]
    schema_profile: Mapped[dict[str, Any]]
    controllable_levers: Mapped[list[Any]]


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


class ArenaRun(Row):
    __tablename__ = "arena_runs"

    workspace_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("workspaces.id"), index=True)
    anchor_count: Mapped[int]
    test_row_count: Mapped[int]
    xgboost_metrics: Mapped[dict[str, Any]]
    csv_llm_metrics: Mapped[dict[str, Any]]
    rowzero_metrics: Mapped[dict[str, Any]]
