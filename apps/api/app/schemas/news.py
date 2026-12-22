"""Official pages found about a business' problems, and the rule each one offers."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from app.schemas.automations import AutomationCreate
from app.schemas.profile import Contract

FindAnswer = Literal["open", "accepted", "refused"]
LookupState = Literal["searched", "stored", "no_topic", "needs_key", "failed"]


class FindOut(Contract):
    """One official page. `quote` is an exact piece of what the search returned for it. `published_at` is an estimate."""

    id: UUID
    problem: str
    site: str
    title: str
    quote: str
    url: str
    published_at: datetime | None
    found_at: datetime
    answer: FindAnswer
    suggestion: AutomationCreate


class LookupOut(Contract):
    """`stored`: searched less than a day ago, so nothing was asked again. `failed` stays until the next day."""

    state: LookupState
    searched_at: datetime | None
    finds: list[FindOut]
