"""Connected apps, the messages sent to them, and the practice order system built into the demo."""

from datetime import datetime
from typing import Literal, NamedTuple
from uuid import UUID

from app.schemas.profile import Contract, LeverValue

AppGroup = Literal["act", "think", "record", "learn"]
AppState = Literal["ready", "off", "needs_key", "failing", "stand_in"]
DeliveryStatus = Literal["waiting", "sent", "failed", "unsure", "not_connected", "not_sent"]


class State(NamedTuple):
    """A part's state and the sentence that says why."""

    state: AppState
    detail: str


class AppOut(Contract):
    """`can_switch` is False for parts that are not a visitor's to turn off, such as the model."""

    app: str
    group: AppGroup
    state: AppState
    is_on: bool
    can_switch: bool
    detail: str
    sent: int
    failed: int
    last_used_at: datetime | None


class AppSwitch(Contract):
    is_on: bool


class Message(Contract):
    """The exact text an app would get. `why` says why this order would not be sent; None when it would."""

    app: str
    state: AppState
    title: str
    body: str
    why: str | None = None


class DeliveryOut(Contract):
    id: UUID
    decision_id: UUID
    external_row_id: str
    app: str
    title: str
    body: str
    status: DeliveryStatus
    attempts: int
    last_error: str | None
    external_url: str | None
    created_at: datetime
    updated_at: datetime


class PracticeOrderOut(Contract):
    external_row_id: str
    changes: dict[str, LeverValue]
    updated_at: datetime
