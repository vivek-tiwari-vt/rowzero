"""What the viewer's team has rented and what is left to spend."""

from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Rental
from app.schemas.own_ai import RentalOut, Spending
from app.services.access import Viewer, require, require_member
from app.services.activity import utc
from app.services.own_ai.store import Own


async def spending(own_ai: Own, session: AsyncSession, who: Viewer) -> Spending:
    """The limit and the sum spent are of this server; the machines listed are the viewer's team's."""
    rows = list(await session.scalars(select(Rental).order_by(Rental.created_at.desc())))
    mine = [r for r in rows if who.team is not None and r.team_id == who.team.id]
    return Spending(
        is_connected=own_ai.rentals.cloud is not None,
        region=own_ai.settings.nebius_region or None,
        limit_usd=float(own_ai.rentals.limit_usd),
        spent_usd=float(sum((r.spent_usd for r in mine), Decimal(0))),
        running=[_out(r) for r in mine if r.stopped_at is None],
        past=[_out(r) for r in mine if r.stopped_at is not None],
        tokens_today_usd=round(own_ai.lm.budget.spent(), 6),
        tokens_per_day_usd=own_ai.lm.budget.limit_usd,
        llm_today_usd=round(own_ai.lm.llm.daily.spent(), 6),
        llm_per_day_usd=own_ai.lm.llm.daily.limit_usd,
        arena_today_usd=round(own_ai.lm.llm.arena.spent(), 6),
        arena_per_day_usd=own_ai.lm.llm.arena.limit_usd,
        has_run_on_nebius=own_ai.rentals.cloud is not None
        and any(r.kind == "job" and r.state == "done" for r in rows),
    )


def _out(rental: Rental) -> RentalOut:
    return RentalOut(
        id=rental.id,
        own_ai_name=rental.own_ai_name,
        kind=rental.kind,
        gpu=rental.gpu,
        usd_per_hour=float(rental.usd_per_hour),
        state=rental.state,
        started_at=utc(rental.started_at) if rental.started_at else None,
        stopped_at=utc(rental.stopped_at) if rental.stopped_at else None,
        spent_usd=float(rental.spent_usd),
        limit_usd=float(rental.limit_usd),
    )


async def stop_all(own_ai: Own, who: Viewer) -> None:
    """ "Stop everything I pay for". What is not confirmed yet stays listed as running."""
    require_member(who)
    require(who, "spend_money")
    await own_ai.rentals.stop_all(datetime.now(UTC), who, team_id=who.team.id)
