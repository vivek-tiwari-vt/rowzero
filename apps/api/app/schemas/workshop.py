"""The model workshop: clean data, made-up rows, trained models, and which one is live."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.schemas.api import ConfusionMatrix
from app.schemas.profile import Contract, LeverValue

Job = Literal["problem", "amount", "new_kind", "column"]
Family = Literal[
    "nvidia_tabular",
    "logistic",
    "random_forest",
    "extra_trees",
    "boosted_trees",
    "neighbours",
    "blend",
    "ridge",
    "nearest_rows",
    "local_density",
    "isolation_forest",
]
Origin = Literal["example", "correction", "known_outcome", "made_up"]
Check = Literal[
    "exact_copy",
    "near_copy",
    "missing_answer",
    "also_in_exam",
    "far_out_number",
    "doubtful_answer",
    "rare_problem",
]
ModelStatus = Literal["tested", "live", "past"]
Outcome = Literal["better", "same", "worse"]


class FindingExample(Contract):
    row: dict[str, Any]
    column: str | None
    answer: str | None
    suggestion: str | None


class Finding(Contract):
    """One check over the rows. `flagged` rows stay in and wait for a person; `removed` rows are left out."""

    check: Check
    rows: int
    action: Literal["removed", "flagged"]
    examples: list[FindingExample] = Field(max_length=5)


class ShapeBin(Contract):
    label: str
    real: float
    made_up: float


class ColumnMatch(Contract):
    """How alike a column looks in the real and the made-up rows: 1 is identical, 0 has nothing in common."""

    column: str
    match: float
    bins: list[ShapeBin]


class MadeUpReport(Contract):
    """`told_apart` is how often a model can tell real from made-up: 0.5 is a coin flip. `used` follows the scores."""

    method: Literal["pattern", "nemotron"]
    rows: int
    columns: list[ColumnMatch]
    pair_match: float
    told_apart: float
    exact_copies: int
    score_without: float
    score_with: float
    used: bool
    sample: list[dict[str, Any]] = Field(max_length=5)


class MapPoint(Contract):
    """A row placed on a flat map where similar rows sit together."""

    x: float
    y: float
    problem: str
    origin: Origin


class DataVersionOut(Contract):
    id: UUID
    number: int
    created_at: datetime
    kept: int
    removed: int
    by_origin: dict[Origin, int]
    by_problem: dict[str, dict[Origin, int]]
    findings: list[Finding]
    made_up: MadeUpReport | None
    map: list[MapPoint]


class DataOut(Contract):
    """What could be learned from right now, and the versions made so far."""

    available: dict[Origin, int]
    exam_rows: int
    new_since_last: int
    versions: list[DataVersionOut]


class Score(Contract):
    """0 to 100, higher is better. `low` and `high` hold the middle 80% of the repeated checks."""

    value: float
    low: float
    high: float


class Exam(Contract):
    """Results on rows no model was trained or picked on. Money figures exist for the job "problem" only."""

    rows: int
    score: float
    simple_guess: float
    average_miss: float | None = None
    caught_usd: float | None = None
    missed_usd: float | None = None
    false_alarms: int | None = None
    honesty_gap: float | None = None
    found_by_problem: dict[str, float] = Field(default_factory=dict)
    confusion: ConfusionMatrix | None = None
    ms_per_row: float


class Verdict(Contract):
    """Against the model that was live when this one was tested. `lost_problems` it used to find and now misses."""

    outcome: Outcome
    chance_better: float
    lost_problems: list[str]


class ModelOut(Contract):
    id: UUID
    job: Job
    target: str
    number: int
    family: Family
    uses_made_up: bool
    status: ModelStatus
    data_number: int
    training_rows: int
    check: Score
    exam: Exam | None
    verdict: Verdict | None
    created_at: datetime
    went_live_at: datetime | None


class JobBoard(Contract):
    """Every model of one job, best check first. `live_id` is None while the built-in NVIDIA model does the job."""

    job: Job
    target: str
    live_id: UUID | None
    models: list[ModelOut]


class ModelsOut(Contract):
    boards: list[JobBoard]
    learnable_columns: list[str]


class GoLive(Contract):
    """`model_id` None gives the job back to the built-in NVIDIA model."""

    job: Job
    target: str
    model_id: UUID | None


class PredictRequest(Contract):
    row: dict[str, Any]


class PredictOut(Contract):
    model_id: UUID
    answer: str | float
    chances: dict[str, float] | None = None
    low: float | None = None
    high: float | None = None
    ms: float


class TrialChange(Contract):
    decision_id: UUID
    external_row_id: str
    before: str
    after: str
    right: Literal["before", "after", "neither"] | None


class Trial(Contract):
    """The new model on orders the live model has already answered."""

    orders: int
    same: int
    changed: list[TrialChange]


class PlannedFix(Contract):
    decision_id: UUID
    external_row_id: str
    changes: dict[str, LeverValue]
    cost_usd: float
    worth_usd: float


class BudgetPoint(Contract):
    budget_usd: float
    worth_usd: float
    fixes: int


class FixPlan(Contract):
    """The set of waiting fixes worth the most within a budget. `in_order_usd` is what the budget buys in arrival order."""

    solver: Literal["highs", "cuopt"]
    waiting: int
    budget_usd: float
    chosen: list[PlannedFix]
    left_out: int
    cost_usd: float
    worth_usd: float
    in_order_usd: float
    curve: list[BudgetPoint]
