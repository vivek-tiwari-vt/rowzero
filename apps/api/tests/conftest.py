import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import REPO_ROOT, Settings
from app.models.entities import Base
from app.schemas.seed import SeedTemplate
from app.services.seeder import load_templates

DATASETS_DIR = REPO_ROOT / "datasets"
PII_KEY = b"test-key"


async def ensure_test_database(database_url: str) -> None:
    url = make_url(database_url)
    if not (url.database or "").endswith("_test"):
        raise RuntimeError(
            f"TEST_DATABASE_URL names database {url.database!r}. Tests drop every table when they finish, "
            "so the database name must end with _test."
        )
    admin = create_async_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        exists = await conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database})
        if not exists:
            await conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    await admin.dispose()


@pytest.fixture
async def settings(tmp_path: Path) -> AsyncIterator[Settings]:
    """SQLite by default; set TEST_DATABASE_URL to run the same tests on Postgres (`make test-api-pg`)."""
    database_url = os.environ.get("TEST_DATABASE_URL")
    if database_url:
        await ensure_test_database(database_url)
    else:
        database_url = f"sqlite+aiosqlite:///{tmp_path / 'rowzero.db'}"
    yield Settings(_env_file=None, database_url=database_url, pii_hash_secret=PII_KEY.decode())
    engine = create_async_engine(database_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest.fixture(scope="session")
def templates() -> list[SeedTemplate]:
    return load_templates(DATASETS_DIR)
