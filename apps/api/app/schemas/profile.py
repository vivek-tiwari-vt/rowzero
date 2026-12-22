from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ColumnKind = Literal["id", "numeric", "categorical", "timestamp", "free_text"]
PiiKind = Literal["email", "phone", "ssn", "card"]
LeverValue = str | int | float


# Here, below every schema that names it, so that none has to import the workshop's.
Job = Literal["problem", "amount", "new_kind", "column"]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("*")
    @classmethod
    def no_nul(cls, value: Any) -> Any:
        """Postgres cannot store a NUL in text although SQLite can, so it is refused before either sees it."""
        if isinstance(value, str) and "\0" in value:
            raise ValueError("Text cannot contain the NUL character.")
        return value


class ColumnProfile(Contract):
    name: str
    kind: ColumnKind
    null_rate: float = Field(ge=0, le=1)
    cardinality: int = Field(ge=0)
    pii_kind: PiiKind | None = None
    pii_masked: bool = False
    lever_candidate: bool = False
    description: str = ""
    values: list[LeverValue] = Field(default_factory=list)


class SchemaProfile(Contract):
    row_count: int = Field(ge=0)
    columns: list[ColumnProfile]

    def column(self, name: str) -> ColumnProfile:
        return next(column for column in self.columns if column.name == name)


class LeverOption(Contract):
    value: LeverValue
    direct_cost_usd: float = Field(ge=0)
    friction_rate: float = Field(ge=0, le=1)
    constraint_expr: str = "True"


class ControllableLever(Contract):
    column: str
    options: list[LeverOption] = Field(min_length=2)
