"""Screens written in OpenUI Lang. The model lays them out; every figure comes from a query tool."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from app.schemas.api import LlmUsage
from app.schemas.profile import Contract

ScreenSource = Literal["example", "built", "generated"]
MAX_PROGRAM = 8000


class ScreenCreate(Contract):
    title: str = Field(min_length=1, max_length=80)
    question: str = Field(max_length=300)
    program: str = Field(min_length=1, max_length=MAX_PROGRAM)
    source: ScreenSource


class ScreenOut(ScreenCreate):
    id: UUID
    created_at: datetime


class ScreenRequest(Contract):
    question: str = Field(min_length=3, max_length=300)
    program: str | None = Field(default=None, max_length=MAX_PROGRAM)


class ScreenDelta(Contract):
    text: str


class ScreenDone(Contract):
    program: str
    model: str
    usage: LlmUsage


class ScreenError(Contract):
    message: str


SCREEN_EVENTS: dict[str, type[Contract]] = {
    "screen_delta": ScreenDelta,
    "screen_done": ScreenDone,
    "screen_error": ScreenError,
}
