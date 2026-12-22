"""What has been spent today, against a limit in dollars. A call reserves its dearest cost first."""

from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Span


class Budget:
    """One day's spending. It starts again at 00:00 UTC."""

    def __init__(self, limit_usd: float) -> None:
        self.limit_usd = limit_usd
        self._day: date | None = None
        self._spent = 0.0

    def spent(self, now: datetime | None = None) -> float:
        today = (now or datetime.now(UTC)).date()
        if today != self._day:
            self._day, self._spent = today, 0.0
        return self._spent

    def add(self, usd: float) -> None:
        self._spent = self.spent() + usd

    def take(self, usd: float) -> bool:
        """Reserves the dollars and says whether they still fitted."""
        if self.spent() + usd > self.limit_usd:
            return False
        self.add(usd)
        return True

    async def load(self, session: AsyncSession, cost: Callable[[dict[str, Any]], float]) -> None:
        """What was spent today before a restart, from the recorded calls; `cost` says what one of them counts."""
        midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        calls = await session.scalars(
            select(Span.attributes).where(Span.name == "ai_call", Span.started_at >= midnight)
        )
        self.add(sum(cost(call) for call in calls))
