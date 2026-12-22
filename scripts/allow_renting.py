"""Let one team rent GPUs with the owner's money: `make allow-renting TEAM=<id>`. Run on the server only."""

import asyncio
import os
import sys
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import Team


async def allow(session: AsyncSession, team_id: str) -> str:
    """Returns the team's name. Exits for an unknown team or a sample team."""
    try:
        team = await session.get(Team, uuid.UUID(team_id))
    except ValueError:
        team = None
    if team is None:
        sys.exit("No team has that id. The id is on the team page; give it as TEAM=<id>.")
    if team.is_demo:
        sys.exit(f"{team.name} is a sample team, which may never rent.")
    team.can_rent = True
    await session.commit()
    return team.name


async def main() -> None:
    config = get_settings()
    engine = make_engine(config.database_url)
    await init_db(engine)
    async with make_sessions(engine)() as session:
        name = await allow(session, os.environ.get("TEAM", ""))
    await engine.dispose()
    print(f"{name} may now rent GPUs.")
    print(f"All rentals together may cost at most ${config.gpu_spend_limit_usd:.2f} (GPU_SPEND_LIMIT_USD).")


if __name__ == "__main__":
    asyncio.run(main())
