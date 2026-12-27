"""Train your own AI: examples, a sealed exam, the cost, training on Nebius, the referee, and opening it to users."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.profile import Contract, Name
from app.schemas.workshop import Outcome

OwnAiKind = Literal["sort", "write"]
Way = Literal["simple", "instructions", "trained"]
ExampleSource = Literal["typed", "orders", "hugging_face", "web", "made_up", "correction"]
Part = Literal["learn", "tune", "exam"]
ExampleState = Literal["kept", "flagged", "removed"]
TextCheck = Literal[
    "exact_copy",
    "near_copy",
    "no_answer",
    "too_long",
    "answer_not_listed",
    "two_answers",
    "second_ai_disagrees",
    "thumbs_down",
]
GpuName = Literal["l40s", "rtx6000", "h100", "h200", "b200"]
Fit = Literal["ready", "untried", "needs_account", "cannot"]
FitReason = Literal[
    "gated",
    "private",
    "needs_author_code",
    "not_a_text_model",
    "already_compressed",
    "no_safetensors",
    "too_large",
    "size_unknown",
    "family_not_listed",
]
LicenceUse = Literal["open", "read_first", "not_for_business"]
OwnModelStatus = Literal["training", "tested", "blocked", "live", "past", "failed"]
Awake = Literal["always", "awake", "waking", "asleep"]
CannotRent = Literal[
    "not_connected",
    "no_limit_set",
    "sign_in",
    "team_not_allowed",
    "not_allowed",
    "over_limit",
    "already_running",
]
RefereeCheck = Literal[
    "same_exam",
    "not_seen",
    "all_answered",
    "score_matches",
    "second_ai",
    "enough_rows",
    "beats_start",
    "beats_guess",
]
RefereeOutcome = Literal["passed", "caution", "blocked"]
CostPart = Literal["write_examples", "get_ready", "training", "exam", "disk", "second_ai"]
Basis = Literal["price_list", "worked_out", "measured"]

HUB_NAME = r"^[A-Za-z0-9][\w.-]{0,95}/[A-Za-z0-9][\w.-]{0,95}$"


class OwnAiCreate(Contract):
    """`answers` is the fixed list a "sort" job chooses from; a "write" job has none."""

    name: str = Field(min_length=2, max_length=60)
    kind: OwnAiKind
    goal: str = Field(min_length=10, max_length=400)
    answers: list[Name] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _answers_fit_kind(self) -> "OwnAiCreate":
        if self.kind == "sort" and len(set(self.answers)) < 2:
            raise ValueError("A sorting job needs at least two different answers to choose from")
        if self.kind == "write" and self.answers:
            raise ValueError("A writing job has no list of answers")
        return self


class Credit(Contract):
    """Where text came from. `licence` None means none was stated."""

    title: str
    address: str
    licence: str | None


class Example(Contract):
    id: UUID
    question: str
    answer: str | None
    source: ExampleSource
    credit: Credit | None
    part: Part | None
    state: ExampleState
    found: list[TextCheck]
    suggestion: str | None


class ExamplePage(Contract):
    total: int
    rows: list[Example]


class ExampleIn(Contract):
    question: str = Field(min_length=1, max_length=4000)
    answer: str = Field(min_length=1, max_length=4000)


class ExamplesIn(Contract):
    rows: list[ExampleIn] = Field(min_length=1, max_length=500)


class ExampleChange(Contract):
    answer: str | None = Field(default=None, min_length=1, max_length=4000)
    state: Literal["kept", "removed"] | None = None


class Gather(Contract):
    """Bring examples in from the business's own orders or from a Hugging Face dataset."""

    source: Literal["orders", "hugging_face"]
    dataset: str | None = Field(default=None, pattern=HUB_NAME)
    question_column: str | None = Field(default=None, max_length=120)
    answer_column: str | None = Field(default=None, max_length=120)
    only_answers: list[Name] = Field(default_factory=list, max_length=20)
    rows: int = Field(default=300, ge=10, le=1000)
    may_use: bool = False


class HubModel(Contract):
    """What Hugging Face says about a model, and whether it can be trained here."""

    name: str
    weights: int | None
    file_bytes: int | None
    family: str | None
    licence: str | None
    licence_use: LicenceUse
    downloads: int
    fit: Fit
    reasons: list[FitReason]
    smallest_gpu: GpuName | None
    is_suggested: bool


class HubDataset(Contract):
    name: str
    licence: str | None
    rows: int | None
    downloads: int
    columns: list[str]
    sample: list[dict[str, str]] = Field(max_length=5)


class TrainChoices(Contract):
    """What to train and how. Changing any of these changes the estimate."""

    ways: list[Way] = Field(min_length=1, max_length=3)
    base: str | None = Field(default=None, pattern=HUB_NAME)
    rounds: int = Field(default=3, ge=1, le=10)
    written_examples: int = Field(default=0, ge=0, le=500)
    gpu: GpuName | None = None


class CostLine(Contract):
    part: CostPart
    low_usd: float
    high_usd: float
    basis: Basis


class GpuChoice(Contract):
    """A GPU the model fits on, what the whole training would cost there, and how long it would take."""

    gpu: GpuName
    memory_gb: int
    usd_per_hour: float
    low_usd: float
    high_usd: float
    low_minutes: float
    high_minutes: float


class Estimate(Contract):
    """`limit_usd` is what the person approves; `worst_case_usd` is what a job left alone could still reach."""

    base: str | None
    learning_examples: int
    learning_tokens: int
    memory_needed_gb: float | None
    chosen: GpuChoice | None
    others: list[GpuChoice]
    lines: list[CostLine]
    low_usd: float
    high_usd: float
    limit_usd: float
    worst_case_usd: float
    open_per_hour_usd: float
    open_per_day_usd: float
    speed_basis: Basis
    prices_read_on: date
    can_rent: bool
    cannot_rent: CannotRent | None


class TrainStart(TrainChoices):
    """`approved_limit_usd` must equal the estimate's limit; anything else is refused with the new estimate."""

    approved_limit_usd: float = Field(ge=0)
    read_licence: bool = False


class CheckResult(Contract):
    """`expected` and `found` are what the check compared, as plain figures."""

    check: RefereeCheck
    outcome: RefereeOutcome
    expected: float | str | None
    found: float | str | None


class RefereeReport(Contract):
    outcome: RefereeOutcome
    checks: list[CheckResult]
    reported_score: float
    recomputed_score: float
    seal: str


class OwnExam(Contract):
    """One model on the sealed exam. `before` is the same model untrained, or the plain instructions.

    `off_list` is the share of answers that were not on the list, for "sort" jobs.
    """

    rows: int
    before: float | None
    after: float
    low: float
    high: float
    outcome: Outcome
    off_list_before: float | None
    off_list_after: float | None
    by_answer: dict[str, float]


class OwnModelOut(Contract):
    id: UUID
    number: int
    way: Way
    base: str | None
    status: OwnModelStatus
    learned_from: int
    written_used: int
    exam: OwnExam | None
    guess_score: float | None
    """What always giving the most common answer scores on the same exam; "sort" jobs only."""
    is_old_exam: bool
    can_download: bool
    referee: RefereeReport | None
    estimated_low_usd: float | None
    estimated_high_usd: float | None
    spent_usd: float | None
    created_at: datetime
    went_live_at: datetime | None
    error: str | None


class OwnAiSummary(Contract):
    id: UUID
    slug: str
    name: str
    kind: OwnAiKind
    goal: str
    is_ready_made: bool
    examples: int
    best_score: float | None
    live_way: Way | None


class OwnAiOut(OwnAiSummary):
    answers: list[str]
    credits: list[Credit]
    by_source: dict[ExampleSource, int]
    by_part: dict[Part, int]
    by_check: dict[TextCheck, int]
    learned_by_answer: dict[str, int]
    seal: str | None
    models: list[OwnModelOut]
    live_id: UUID | None
    awake: Awake
    asked: int
    thumbs_up: int
    thumbs_down: int
    run_id: UUID | None


class OwnGoLive(Contract):
    model_id: UUID


class OwnLiveOut(Contract):
    """`access_key` is shown this once; only its hash is stored."""

    own_ai: OwnAiOut
    access_key: str | None


class Claim(Contract):
    text: str = Field(min_length=1, max_length=400)


class ClaimVerdict(Contract):
    """A claim passes when every figure in it is one the referee recomputed."""

    outcome: Literal["passed", "blocked", "no_figure"]
    claimed: list[float]
    real_score: float
    low: float
    high: float


class Ask(Contract):
    question: str = Field(min_length=1, max_length=1000)


class AskOut(Contract):
    answer: str
    is_clear: bool
    chances: dict[str, float] | None
    way: Way
    ms: float


class Thumbs(Contract):
    """A thumbs down keeps the question, with the right answer if the user gives one."""

    is_good: bool
    question: str = Field(min_length=1, max_length=1000)
    answer: str = Field(min_length=1, max_length=4000)
    right_answer: str | None = Field(default=None, min_length=1, max_length=4000)


class OwnAiCard(Contract):
    """What a user of the finished AI may know about it."""

    slug: str
    name: str
    kind: OwnAiKind
    goal: str
    answers: list[str]
    way: Way
    base: str | None
    score: float
    low: float
    high: float
    exam_rows: int
    guess_score: float | None
    learned_by_answer: dict[str, int]
    samples: list[str] = Field(max_length=3)
    """Messages to try it with, from what a ready-made AI learned from. None of a person's own AI."""
    awake: Awake
    credits: list[Credit]


class ExamAnswer(Contract):
    """One exam question with what was answered before and after training; None where nothing was asked.

    `right_answer` is the kept answer for a "write" job, whose `vote` says which of the two the second AI
    preferred.
    """

    question: str
    right_answer: str
    before: str | None
    after: str | None
    is_right_before: bool | None
    is_right_after: bool | None
    vote: Literal["new", "start", "neither"] | None


class RentalOut(Contract):
    """One machine at Nebius that costs money while it runs."""

    id: UUID
    own_ai_name: str
    kind: Literal["job", "endpoint"]
    gpu: GpuName
    usd_per_hour: float
    state: str
    started_at: datetime | None
    stopped_at: datetime | None
    spent_usd: float
    limit_usd: float


class Spending(Contract):
    """`limit_usd` is the owner's ceiling for all rented GPUs together; 0 means renting is off."""

    is_connected: bool
    region: str | None
    limit_usd: float
    spent_usd: float
    running: list[RentalOut]
    past: list[RentalOut]
    tokens_today_usd: float
    tokens_per_day_usd: float
    has_run_on_nebius: bool
    # The language model behind the other pages, all of it and the Arena's share of it, since 00:00 UTC.
    llm_today_usd: float = 0
    llm_per_day_usd: float = 0
    arena_today_usd: float = 0
    arena_per_day_usd: float = 0


class HubConnect(Contract):
    token: str = Field(min_length=8, max_length=200)


class HubAccountOut(Contract):
    is_connected: bool
    can_connect: bool
    username: str | None
