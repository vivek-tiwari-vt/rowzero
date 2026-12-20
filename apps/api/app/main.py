from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import Settings, get_settings
from app.db import init_db, make_engine, make_sessions
from app.services.seeder import seed_if_empty


def create_app(settings: Settings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        config = settings or get_settings()
        engine = make_engine(config.database_url)
        await init_db(engine)
        app.state.sessions = make_sessions(engine)
        async with app.state.sessions() as session:
            await seed_if_empty(session, config.datasets_dir, config.pii_hash_secret.encode())
        yield
        await engine.dispose()

    return FastAPI(title="RowZero API", version="3.0.0", lifespan=lifespan)


app = create_app()
