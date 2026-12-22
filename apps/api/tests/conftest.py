import json
import os
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
import pytest
from fakes import HELD_WHILE_WAITING, waits_outside
from fastapi import FastAPI
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine

from adapters.fallback_engine import CalibratedHybridFallbackEngine
from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.models.entities import Base
from app.schemas.seed import SeedTemplate
from app.services.gpu_client import GpuClient, Tier
from app.services.nebius_llm import NebiusLLM
from app.services.seeder import load_templates
from checkpoint_store import CheckpointStore, MemoryObjects
from server import create_app as create_worker_app
from worker import Worker

TOKEN_FACTORY = "https://api.tokenfactory.nebius.com/v1"
LISTED_MODELS = ["nvidia/Nemotron-3_5-Lightning", "zai-org/GLM-5.4", "nvidia/Nemotron-3.5-Super-VL"]

DATASETS_DIR = REPO_ROOT / "datasets"
PII_KEY = b"test-key"

# Token Factory, Hugging Face, endpoints and outside apps are all stood in for by this transport.
_answer = httpx.MockTransport.handle_async_request


async def _asked(transport: httpx.MockTransport, request: httpx.Request) -> httpx.Response:
    waits_outside(f"{request.method} {request.url.host}{request.url.path}")
    return await _answer(transport, request)


httpx.MockTransport.handle_async_request = _asked


@pytest.fixture(autouse=True)
def nothing_waits_with_a_connection() -> Iterator[None]:
    """In every test: no task holds a database connection while it asks something outside."""
    HELD_WHILE_WAITING.clear()
    yield
    assert not HELD_WHILE_WAITING, "A connection was held while waiting:\n" + "\n".join(
        sorted(set(HELD_WHILE_WAITING))
    )


async def ensure_test_database(database_url: str) -> None:
    url = make_url(database_url)
    if not (url.database or "").endswith("_test"):
        raise RuntimeError(
            f"TEST_DATABASE_URL names database {url.database!r}. Tests drop every table when they finish, "
            "so the database name must end with _test."
        )
    admin = create_async_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        exists = await conn.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
        )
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
    yield Settings(_env_file=None, database_url=database_url, pii_hash_secret=PII_KEY.decode(), heartbeat_s=0)
    engine = create_async_engine(database_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest.fixture(scope="session")
def templates() -> list[SeedTemplate]:
    return load_templates(DATASETS_DIR)


@pytest.fixture
def worker() -> Worker:
    """The real worker on its CPU fallback engine, with checkpoints kept in memory."""
    return Worker(CalibratedHybridFallbackEngine(), CheckpointStore(MemoryObjects()))


class WorkerTransport(httpx.ASGITransport):
    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        waits_outside(f"scoring engine {request.url.path}")
        return await super().handle_async_request(request)


def tier(name: str, worker: Worker) -> Tier:
    transport = WorkerTransport(app=create_worker_app(worker))
    return Tier(name, httpx.AsyncClient(transport=transport, base_url=f"http://{name}"))


@pytest.fixture
def gpu(worker: Worker) -> GpuClient:
    return GpuClient([tier("primary", worker)], score_timeout_s=3.0)


@dataclass
class ScriptedTokenFactory:
    """Stands in for the Token Factory HTTP endpoint only: it lists models and plays back scripted replies.

    A reply is an assistant message dict, or a function of the request body that returns one.
    """

    replies: list[Any] = field(default_factory=list)
    requests: list[dict[str, Any]] = field(default_factory=list)
    models: list[str] = field(default_factory=lambda: list(LISTED_MODELS))

    def handle(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={"object": "list", "data": [{"id": name, "object": "model"} for name in self.models]},
            )
        body = json.loads(request.content)
        self.requests.append(body)
        reply = self.replies.pop(0)
        message = reply(body) if callable(reply) else reply
        return httpx.Response(
            200,
            json={
                "id": "chatcmpl-test",
                "object": "chat.completion",
                "created": 0,
                "model": body["model"],
                "choices": [
                    {"index": 0, "finish_reason": "stop", "message": {"role": "assistant"} | message}
                ],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
            },
        )

    def llm(self) -> NebiusLLM:
        return NebiusLLM(
            "test-key",
            TOKEN_FACTORY,
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(self.handle)),
        )


@pytest.fixture
def token_factory() -> ScriptedTokenFactory:
    return ScriptedTokenFactory()


def no_internet(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("Tests never use the network.")


@dataclass
class Api:
    client: httpx.AsyncClient
    app: FastAPI


@asynccontextmanager
async def running(
    settings: Settings,
    gpu: GpuClient,
    llm: NebiusLLM | None = None,
    outside: httpx.AsyncBaseTransport | None = None,
    **own_ai: Any,
) -> AsyncIterator[Api]:
    """`own_ai` are the stand-ins `create_app` takes. Without one, Hugging Face does not answer."""
    own_ai.setdefault("hub_http", httpx.AsyncClient(transport=httpx.MockTransport(no_internet)))
    app = create_app(settings, gpu=gpu, llm=llm, outside_transport=outside, **own_ai)
    transport = httpx.ASGITransport(app=app)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=transport, base_url="http://api") as client,
    ):
        yield Api(client, app)


@pytest.fixture
async def api(settings: Settings, gpu: GpuClient) -> AsyncIterator[Api]:
    """The API with no Token Factory key, in front of the real worker."""
    async with running(settings, gpu) as started:
        yield started


@pytest.fixture
async def api_with_llm(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory
) -> AsyncIterator[Api]:
    async with running(settings, gpu, token_factory.llm()) as started:
        yield started
