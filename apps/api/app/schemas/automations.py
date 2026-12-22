"""Automation rules: when every condition holds, do this. Rules hold no free text, so a public demo shows none."""

from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.profile import Contract, LeverValue, SentValue

ConditionField = Literal[
    "problem", "at_stake_usd", "fix_cost_usd", "worth_usd", "certainty", "unusual_score", "column"
]
Operator = Literal["is", "is_not", "over", "under"]
AutomationOutcome = Literal["start_fix", "ask_person", "note_only"]
NUMBER_FIELDS = ("at_stake_usd", "fix_cost_usd", "worth_usd", "certainty", "unusual_score")


class Condition(Contract):
    """`certainty` and `unusual_score` run from 0 to 1. `column` compares one column of the order."""

    field: ConditionField
    column: str | None = Field(default=None, max_length=80)
    op: Operator
    value: SentValue

    @model_validator(mode="after")
    def fits(self) -> Self:
        is_number = isinstance(self.value, int | float) and not isinstance(self.value, bool)
        if (self.field == "column") != (self.column is not None):
            raise ValueError("Give 'column' exactly when the field is 'column'.")
        if self.field in NUMBER_FIELDS and self.op not in ("over", "under"):
            raise ValueError(f"{self.field} is a number: use 'over' or 'under'.")
        if self.field == "problem" and self.op not in ("is", "is_not"):
            raise ValueError("problem is a name: use 'is' or 'is_not'.")
        if self.op in ("over", "under") and not is_number:
            raise ValueError(f"'{self.op}' needs a number.")
        return self


class AutomationTry(Contract):
    conditions: list[Condition] = Field(min_length=1, max_length=4)
    outcome: AutomationOutcome


class AutomationCreate(AutomationTry):
    is_enabled: bool = True


class AutomationUpdate(Contract):
    conditions: list[Condition] | None = Field(default=None, min_length=1, max_length=4)
    outcome: AutomationOutcome | None = None
    is_enabled: bool | None = None


class AutomationOut(AutomationCreate):
    """`matched` counts the stored decisions this rule decided."""

    id: UUID
    position: int
    matched: int
    created_at: datetime


class AutomationOrder(Contract):
    ids: list[UUID] = Field(max_length=1000)


class StopSwitch(Contract):
    is_stopped: bool


class DecidedBy(Contract):
    """Why an order was started, sent to a person or only noted."""

    by: Literal["automation", "limit", "mode", "stop"]
    automation_id: UUID | None = None
    limit_usd: float | None = None


class AutomationPreview(Contract):
    """What a rule would have changed over the stored orders that have a fix."""

    orders: int
    matched: int
    before: dict[AutomationOutcome, int]
    after: dict[AutomationOutcome, int]
    started_cost_usd: float
    started_worth_usd: float
    example_ids: list[UUID]
