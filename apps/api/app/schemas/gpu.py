"""The API's copy of the worker contracts (spec 2.2). `tests/test_gpu_client.py` fails when the two drift."""

from typing import Any, Literal

from pydantic import Field

from app.schemas.profile import Contract

MAX_CLASSES = 10
MAX_ROWS = 128
MIN_ANCHORS = 2
ColumnKind = Literal["numeric", "categorical", "free_text"]


class AnchorRowSpec(Contract):
    row_data: dict[str, Any]
    label: str
    rationale: str | None = None


class GPUContextBundle(Contract):
    workspace_id: str = Field(min_length=1)
    policy_version: int
    task_type: Literal["classification", "hybrid"]
    target_column: str
    regression_column: str | None = None
    natural_language_policy: str
    column_descriptions: dict[str, str]
    class_descriptions: dict[str, str] = Field(min_length=2)
    safe_classes: list[str] = Field(min_length=1)
    column_kinds: dict[str, ColumnKind] = Field(min_length=1)
    anchors: list[AnchorRowSpec] = Field(min_length=MIN_ANCHORS)


class GPUBatchScoreRequest(Contract):
    workspace_id: str
    rows: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_ROWS)
    context_key: str | None = None


class GPURowScore(Contract):
    predicted_class: str
    class_probabilities: dict[str, float]
    p_safe: float
    quantiles: dict[str, float] | None = None
    ood_score: float = Field(ge=0, le=1)


class GPUBatchScoreResponse(Contract):
    scores: list[GPURowScore]
    gpu_inference_ms: float
    gpu_device_name: str
    gpu_vram_allocated_mb: float
    engine_used: str
    context_key: str
    unobserved_classes: list[str] = Field(default_factory=list)


class ContextSyncResponse(Contract):
    workspace_id: str
    policy_version: int
    anchor_count: int
    context_key: str
    persisted: bool
    engine_used: str
    policy_predicates: list[str]
    policy_clauses_not_applied: list[str]
    unobserved_classes: list[str]
    fit_ms: float
    checkpoint_ms: float
