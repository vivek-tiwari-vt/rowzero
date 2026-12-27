from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

ENGINE_CUDA = "kumo-tlp+kumo-tabular-large-cuda"
ENGINE_CPU = "kumo-tabular-small-cpu"
ENGINE_FALLBACK = "cpu-dev-fallback"
MAX_CLASSES = 10
# SDM 0.4.0 KumoLabsTLP limits the labels in its context, not the number of descriptions.
TLP_MAX_CLASSES = 8
MAX_ROWS = 128
MIN_ANCHORS = 2
MAX_LEARN_ROWS = 400
MAX_ASK_ROWS = 200
ColumnKind = Literal["numeric", "categorical", "free_text"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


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

    @model_validator(mode="after")
    def bundle_is_consistent(self) -> Self:
        classes = set(self.class_descriptions)
        if len(classes) > MAX_CLASSES:
            raise ValueError(
                f"{len(classes)} classes were sent; the limit is {MAX_CLASSES} for a workspace. "
                f"Keep the {MAX_CLASSES - 1} most frequent classes and bucket the rest into 'other_review'."
            )
        if not set(self.safe_classes) <= classes:
            raise ValueError("safe_classes must be a subset of the described classes")
        unknown = {anchor.label for anchor in self.anchors} - classes
        if unknown:
            raise ValueError(f"anchor labels {sorted(unknown)} are not described classes")
        outcomes = {self.target_column, self.regression_column} & set(self.column_kinds)
        if outcomes:
            raise ValueError(f"outcome columns {sorted(outcomes)} must not be listed as feature columns")
        if (self.task_type == "hybrid") != (self.regression_column is not None):
            raise ValueError(
                "task_type 'hybrid' needs a regression_column, and 'classification' must not have one"
            )
        if self.regression_column is not None:
            values = [anchor.row_data.get(self.regression_column) for anchor in self.anchors]
            known = [value for value in values if value is not None]
            if any(isinstance(value, bool) or not isinstance(value, int | float) for value in known):
                raise ValueError(
                    f"{self.regression_column!r} in an anchor's row_data must be a number or absent"
                )
            if len(known) < MIN_ANCHORS:
                raise ValueError(
                    f"at least {MIN_ANCHORS} anchors need a numeric {self.regression_column!r} in row_data; "
                    "anchors without one are used for the classes only"
                )
        return self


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


class FitPredictRequest(Contract):
    """Learn from `rows` and `answers`, answer `ask`, keep nothing."""

    task: Literal["classification", "regression"]
    column_kinds: dict[str, ColumnKind] = Field(min_length=1)
    rows: list[dict[str, Any]] = Field(min_length=MIN_ANCHORS, max_length=MAX_LEARN_ROWS)
    answers: list[str] | list[float]
    ask: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_ASK_ROWS)
    natural_language_policy: str = ""
    column_descriptions: dict[str, str] = Field(default_factory=dict)
    class_descriptions: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def answers_fit(self) -> Self:
        if len(self.answers) != len(self.rows):
            raise ValueError(f"{len(self.rows)} rows need as many answers; {len(self.answers)} were sent")
        names = all(isinstance(answer, str) for answer in self.answers)
        if names != (self.task == "classification"):
            raise ValueError(
                "classification needs answers that are names, regression answers that are numbers"
            )
        if names and not 2 <= len(set(self.answers)) <= MAX_CLASSES:
            raise ValueError(f"classification needs 2 to {MAX_CLASSES} different answers")
        return self


class FitPredictResponse(Contract):
    """`chances[i][j]` is row i's chance of `classes[j]`; `quantiles[i]` is row i's p10, p50 and p90."""

    classes: list[str] | None = None
    chances: list[list[float]] | None = None
    quantiles: list[tuple[float, float, float]] | None = None
    ms: float
    engine_used: str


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
