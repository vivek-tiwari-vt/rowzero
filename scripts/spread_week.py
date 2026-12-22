"""Lays the demo businesses' orders over the past week, after they were scored, and stores what the seed
left so that putting a demo back returns to it. A second run changes nothing.

Uses the API's own database (DATABASE_URL), and checks that it is that one: make demo-seed, or
cd apps/api && PYTHONPATH=. uv run --python 3.12 python ../../scripts/spread_week.py [--api URL]
"""

import argparse
import asyncio
import sys
from datetime import UTC, datetime
from uuid import UUID

from seed_demo import ApiError, call

from app.config import get_settings
from app.db import make_engine, make_sessions
from app.services.sample_week import check_same_database, spread
from app.services.workspaces import Conflict


def newest_orders(api: str) -> list[UUID]:
    """The newest order of each demo business, as the API names it."""
    return [
        UUID(order["id"])
        for business in call(api, "GET", "/workspaces")
        if business["is_sample"]
        for order in call(api, "GET", f"/workspaces/{business['slug']}/decisions?limit=1")["decisions"]
    ]


async def lay_week(newest: list[UUID]) -> None:
    engine = make_engine(get_settings().database_url)
    try:
        async with make_sessions(engine)() as session, session.begin():
            await check_same_database(session, newest)
            moved = await spread(session, datetime.now(UTC))
    finally:
        await engine.dispose()
    for slug, orders in moved.items():
        print(f"{slug}: {f'{orders} orders laid over the week' if orders else 'left as it was'}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--api", default="http://localhost:8000/api/v1")
    try:
        asyncio.run(lay_week(newest_orders(parser.parse_args().api.rstrip("/"))))
    except (ApiError, Conflict) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
