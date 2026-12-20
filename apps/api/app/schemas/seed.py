from typing import Any, Literal, Self

from pydantic import Field, model_validator

from app.schemas.profile import Contract, ControllableLever

MAX_CLASSES = 10
Rows = list[dict[str, Any]]


class ZeroDay(Contract):
    description: str
    stream_start: int = Field(ge=0)
    holdout_start: int = Field(ge=0)


class EvidenceRef(Contract):
    row_id: str
    split: Literal["stream"]
    kind: str
    image: str


class SeedTemplate(Contract):
    slug: str
    name: str
    id_column: str
    target_column: str
    regression_column: str | None
    value_at_risk_column: str
    free_text_column: str
    pii_columns: list[str]
    classes: list[str] = Field(min_length=2, max_length=MAX_CLASSES)
    safe_classes: list[str] = Field(min_length=1)
    class_descriptions: dict[str, str]
    column_descriptions: dict[str, str]
    natural_language_policy: str
    controllable_levers: list[ControllableLever]
    zero_day: ZeroDay
    evidence: list[EvidenceRef]
    anchors: Rows
    validation: Rows
    stream: Rows
    holdout: Rows

    @model_validator(mode="after")
    def names_are_consistent(self) -> Self:
        if set(self.class_descriptions) != set(self.classes):
            raise ValueError(f"{self.slug}: class_descriptions must describe exactly the classes")
        if not set(self.safe_classes) <= set(self.classes):
            raise ValueError(f"{self.slug}: safe_classes must be a subset of classes")
        unknown = {lever.column for lever in self.controllable_levers} - set(self.column_descriptions)
        if unknown:
            raise ValueError(f"{self.slug}: lever columns {sorted(unknown)} are not described columns")
        return self
