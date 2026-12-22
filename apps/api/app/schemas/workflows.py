"""Workflows: work the product does from start to finish by itself, one visible step at a time."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.profile import Contract
from app.schemas.record import Actor
from app.schemas.workshop import Job

WorkflowKind = Literal["improve_models", "clear_queue", "health_round", "train_own_ai"]
WorkflowStepName = Literal[
    "collect_rows",
    "clean_rows",
    "make_rows",
    "train_models",
    "compare_models",
    "final_exam",
    "trial_run",
    "go_live",
    "find_waiting",
    "plan_fixes",
    "start_fixes",
    "check_parts",
    "check_score",
    "test_recovery",
    "gather_examples",
    "check_examples",
    "set_exam_aside",
    "write_examples",
    "score_before",
    "agree_cost",
    "train_on_gpu",
    "pick_best",
    "sit_exam",
    "referee",
    "open_to_users",
    "report",
]
STEPS: dict[WorkflowKind, tuple[WorkflowStepName, ...]] = {
    "improve_models": (
        "collect_rows",
        "clean_rows",
        "make_rows",
        "train_models",
        "compare_models",
        "final_exam",
        "trial_run",
        "go_live",
        "report",
    ),
    "clear_queue": ("find_waiting", "plan_fixes", "start_fixes", "report"),
    "health_round": ("check_parts", "check_score", "test_recovery", "report"),
    "train_own_ai": (
        "gather_examples",
        "check_examples",
        "set_exam_aside",
        "write_examples",
        "score_before",
        "agree_cost",
        "train_on_gpu",
        "pick_best",
        "sit_exam",
        "referee",
        "open_to_users",
        "report",
    ),
}
StepStatus = Literal["waiting", "running", "done", "skipped", "failed", "needs_you"]
RunStatus = Literal["running", "needs_you", "done", "failed", "stopped"]
Trigger = Literal["button", "corrections", "orders", "schedule", "workflow"]


class WorkflowSettings(Contract):
    """`finish_alone` lets the last step act by itself when its own checks pass; otherwise it asks a person."""

    finish_alone: bool = False
    after_corrections: int | None = Field(default=None, ge=1, le=100)
    after_orders: int | None = Field(default=None, ge=5, le=1000)
    every_hours: int | None = Field(default=None, ge=1, le=168)
    made_up_per_problem: int = Field(default=20, ge=0, le=100)
    budget_usd: float = Field(default=50, ge=0, le=100_000)


class WorkflowUpdate(Contract):
    is_on: bool
    settings: WorkflowSettings


class WorkflowStart(Contract):
    """`job` and `target` narrow "improve_models" to one job; without them it covers every job the data allows."""

    job: Job | None = None
    target: str | None = Field(default=None, max_length=80)
    finish_alone: bool | None = None


class WorkflowStep(Contract):
    """`facts` are the figures the step found; each step name always reports the same keys."""

    name: WorkflowStepName
    status: StepStatus
    started_at: datetime | None = None
    ms: float | None = None
    facts: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None


class WorkflowRunOut(Contract):
    id: UUID
    kind: WorkflowKind
    workspace_slug: str
    trigger: Trigger
    started_by: Actor
    status: RunStatus
    started_at: datetime
    finished_at: datetime | None
    trace_id: str
    steps: list[WorkflowStep]


class WorkflowOut(Contract):
    kind: WorkflowKind
    is_on: bool
    settings: WorkflowSettings
    runs: int
    last_run: WorkflowRunOut | None


class WorkflowAnswer(Contract):
    """The person's reply to a run that needs them. A cost question also names the new limit they saw."""

    go: bool
    approved_limit_usd: float | None = Field(default=None, ge=0)
