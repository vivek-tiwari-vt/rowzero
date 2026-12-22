"""Lays the demo businesses' orders over the past week, after they were scored. A second run changes nothing.

Uses the API's own database (DATABASE_URL): make demo-seed, or
cd apps/api && PYTHONPATH=. uv run --python 3.12 python ../../scripts/spread_week.py [--now ISO-TIME]
"""

import argparse
import asyncio
from datetime import UTC, datetime

from app.config import get_settings
from app.db import make_engine, make_sessions
from app.services.sample_week import spread


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--now", type=datetime.fromisoformat, help="the newest moment, with its offset")
    now = parser.parse_args().now or datetime.now(UTC)
    if now.tzinfo is None:
        parser.error("--now needs an offset, as in 2026-12-22T18:00:00+00:00")
    engine = make_engine(get_settings().database_url)
    async with make_sessions(engine)() as session, session.begin():
        moved = await spread(session, now.astimezone(UTC))
    await engine.dispose()
    for slug, orders in moved.items():
        print(f"{slug}: {f'{orders} orders laid over the week' if orders else 'left as it was'}")


if __name__ == "__main__":
    asyncio.run(main())
