import asyncio
import contextlib
import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from httpx import AsyncBaseTransport
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm.exc import StaleDataError

from app.config import Settings, get_settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import WorkflowRun, Workspace
from app.routes import (
    accounts,
    apps,
    automations,
    decisions,
    hub,
    insights,
    news,
    own_ai,
    record,
    screens,
    spending,
    system,
    workflows,
    workshop,
    workspaces,
)
from app.routes.deps import BodyLimit, NoNul, RateLimited, SameOrigin, note_visit
from app.services import activity, logs
from app.services.access import Forbidden
from app.services.accounts import SignInFailed, remove_expired_demo_teams
from app.services.budget import Budget
from app.services.connectors import outside
from app.services.counterfactual import ConstraintError
from app.services.deliveries import Sender
from app.services.gpu_client import GpuClient, WorkerRejected, WorkerUnavailable, gpu_client_from_urls
from app.services.health import Health
from app.services.heartbeat import Heartbeat
from app.services.idle_businesses import remove_idle
from app.services.nebius_llm import OWN_AI, LlmReplyInvalid, LlmUnavailable, NebiusLLM
from app.services.own_ai.bucket import Bucket
from app.services.own_ai.instructions import Lm
from app.services.own_ai.live import recover_openings
from app.services.own_ai.ready_made import ReadyMade
from app.services.own_ai.rentals import Cloud
from app.services.own_ai.rentals import connect as connect_rentals
from app.services.own_ai.store import Own
from app.services.profiler import TablesBusy
from app.services.rate_limiter import SlidingWindowLimiter
from app.services.restore import restore_idle
from app.services.sample_week import keep_week
from app.services.seeder import GENERATED, load_templates, seed_if_empty
from app.services.stream_manager import StreamManager
from app.services.trace_export import exporter
from app.services.tracing import RecordRequests, recorder
from app.services.web_research import web
from app.services.workflows import Engine
from app.services.workspaces import Conflict, NotFound, Rejected

API = "/api/v1"
SCREENS_PER_15M = 20
START_CONNECT_S = 15.0
logger = logging.getLogger(__name__)
STATUS = {
    SignInFailed: 401,
    TablesBusy: 503,
    Forbidden: 403,
    NotFound: 404,
    Conflict: 409,
    Rejected: 422,
    ConstraintError: 422,
    WorkerRejected: 502,
    LlmReplyInvalid: 502,
    WorkerUnavailable: 503,
    LlmUnavailable: 503,
}


def create_app(
    settings: Settings | None = None,
    gpu: GpuClient | None = None,
    llm: NebiusLLM | None = None,
    *,
    outside_transport: AsyncBaseTransport | None = None,
    cloud: Cloud | None = None,
    bucket: Bucket | None = None,
    hub_http: httpx.AsyncClient | None = None,
    seed_own_ai: bool = True,
    endpoint_http: httpx.AsyncClient | None = None,
) -> FastAPI:
    """The keyword arguments stand in for Composio and Tavily, Nebius AI Cloud, its bucket, Hugging Face and a
    model's endpoint."""
    config = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logs.setup()
        if config.public_demo_mode and config.trusted_proxy_hops == 0:
            logger.warning(
                "TRUSTED_PROXY_HOPS is 0: behind a proxy every visitor then shares one rate limit. Set it to "
                "the number of proxies in front of the web server (1 behind ngrok)."
            )
        engine = make_engine(config.database_url)
        await init_db(engine)
        state = app.state
        state.sessions = make_sessions(engine)
        async with state.sessions() as session:
            await seed_if_empty(session, config.datasets_dir, config.pii_hash_secret.encode())
        state.gpu = gpu or gpu_client_from_urls(
            config.gpu_worker_url,
            config.gpu_worker_fallback_url,
            config.gpu_timeout_s,
            config.worker_token.get_secret_value(),
        )
        state.llm = llm or NebiusLLM(
            config.nebius_api_key,
            config.nebius_base_url,
            config.nebius_fast_model_id,
            config.nebius_reasoning_model_id,
        )
        # A provider that hangs must not hold the whole site back; the heartbeat keeps trying.
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(state.llm.connect(), START_CONNECT_S)
        state.llm.prices = (config.llm_input_usd_per_mtok, config.llm_output_usd_per_mtok)
        state.llm.daily.limit_usd = config.llm_spend_limit_usd_per_day
        state.llm.arena.limit_usd = config.arena_spend_limit_usd_per_day
        async with state.sessions() as session:
            await state.llm.load_spending(session)
        state.sender = Sender(state.sessions)
        templates = load_templates(config.datasets_dir)
        state.streams = StreamManager(
            state.sessions,
            state.gpu,
            state.sender,
            config.auto_start_ceiling_usd,
            {template.slug: len(template.stream) for template in templates},
        )
        activity.announce_on(state.sessions, state.streams)
        recorder.start(state.sessions)
        outside.start(config, templates, outside_transport)
        web.start(state.sessions, config.tavily_api_key.get_secret_value(), outside_transport)
        exporter.start(config)
        state.health = Health(state.sessions, state.gpu, state.llm)
        state.heartbeat = Heartbeat(state.sessions, state.health, config.heartbeat_s)
        state.workflows = Engine(
            state.sessions,
            state.gpu,
            state.streams,
            state.sender,
            state.health,
            config.auto_start_ceiling_usd,
        )
        rentals = connect_rentals(config, state.sessions)
        rentals.cloud = cloud or rentals.cloud
        state.own = Own(
            state.sessions,
            config,
            rentals,
            bucket or (Bucket.connect(config) if config.is_nebius_connected else None),
            hub_http or httpx.AsyncClient(),
            Lm(state.llm, Budget(config.token_spend_limit_usd_per_day)),
            endpoint_http or httpx.AsyncClient(),
        )
        state.workflows.own = state.own
        async with state.sessions() as session:
            await state.own.lm.budget.load(
                session, lambda call: call.get("cost_usd", 0) if call.get("feature") == OWN_AI else 0
            )
        await rentals.reconcile(datetime.now(UTC))
        await recover_openings(state.own)
        ready = ReadyMade(state.own) if seed_own_ai else None
        if ready:
            await ready.beat(datetime.now(UTC))
        await state.workflows.recover()

        async def end_work(slug: str) -> None:
            """Before a business is removed: nothing of it may still be at work."""
            await state.streams.forget(slug)
            named = select(Workspace.id).where(Workspace.slug == slug).scalar_subquery()
            await state.workflows.forget(WorkflowRun.workspace_id == named)

        state.end_work = end_work

        async def expire_demo_teams(now: datetime) -> None:
            async def halt(_: UUID, own_ai_ids: list[UUID]) -> None:
                # A demo team may not rent, so there is no machine to stop and no file to remove.
                await state.workflows.forget(WorkflowRun.own_ai_id.in_(own_ai_ids))

            async with state.sessions() as session:
                for slug in await remove_expired_demo_teams(session, now, end_work, halt):
                    await state.gpu.drop(slug)

        async def restore_idle_demos(now: datetime) -> None:
            await restore_idle(state.sessions, config.datasets_dir, now, state.workflows)

        async def remove_idle_businesses(now: datetime) -> None:
            await remove_idle(state.own, state.workflows, state.gpu, end_work, now)

        async def keep_demo_week(now: datetime) -> None:
            await keep_week(state.sessions, state.streams, now)

        async def business_slugs() -> set[str]:
            async with state.sessions() as session:
                return set(await session.scalars(select(Workspace.slug)))

        async def forget_removed_contexts(_: datetime) -> None:
            await state.gpu.prune(business_slugs)

        state.heartbeat.jobs += [
            expire_demo_teams,
            restore_idle_demos,
            remove_idle_businesses,
            keep_demo_week,
            state.workflows.due,
            state.own.rentals.beat,
            state.sender.beat,
            forget_removed_contexts,
            web.due,
        ]
        if ready:
            state.heartbeat.jobs.append(ready.beat)
        state.heartbeat.start()
        yield
        await state.heartbeat.stop()
        await state.workflows.close()
        await state.own.close()
        if state.own.rentals.cloud is not None and cloud is None:
            await state.own.rentals.cloud.aclose()
        await state.streams.close()
        await state.sender.close()
        await web.stop()
        await outside.stop()
        await recorder.stop()
        await exporter.stop()
        await state.llm.aclose()
        await state.gpu.aclose()
        await engine.dispose()

    app = FastAPI(title="RowZero API", version="3.0.0", lifespan=lifespan)
    app.state.settings = config
    app.state.score_limiter = SlidingWindowLimiter(config.rate_limit_scores_per_15m)
    app.state.forensics_limiter = SlidingWindowLimiter(config.rate_limit_forensics_per_15m)
    app.state.auth_limiter = SlidingWindowLimiter(config.rate_limit_auth_per_15m)
    app.state.screen_limiter = SlidingWindowLimiter(SCREENS_PER_15M)
    app.state.new_business_limiter = SlidingWindowLimiter(config.new_businesses_per_day, window_s=86400)
    app.state.ask_limiter = SlidingWindowLimiter(60, window_s=3600)
    origins = [origin.strip() for origin in config.cors_origins.split(",") if origin.strip()]
    app.add_middleware(BodyLimit)
    app.add_middleware(SameOrigin, allowed=origins)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RecordRequests, prefix=API)
    # Added last, so it runs first: nothing looks such an address up.
    app.add_middleware(NoNul)
    routers = (
        system.router,
        accounts.router,
        record.router,
        workspaces.router,
        decisions.router,
        automations.router,
        apps.router,
        insights.router,
        workshop.router,
        workflows.router,
        screens.router,
        news.router,
        own_ai.router,
        hub.router,
        spending.router,
    )
    for router in routers:
        app.include_router(router, prefix=API, dependencies=[Depends(note_visit)])
    for folder in ("evidence", "connect_samples"):
        app.mount(
            f"{API}/assets/{folder}",
            StaticFiles(directory=config.datasets_dir / GENERATED / folder, check_dir=False),
        )

    def as_status(status: int):
        async def respond(_: Request, error: Exception) -> JSONResponse:
            return JSONResponse({"detail": str(error)}, status_code=status)

        return respond

    for error_type, status in STATUS.items():
        app.add_exception_handler(error_type, as_status(status))

    @app.exception_handler(StaleDataError)
    async def vanished(_: Request, __: StaleDataError) -> JSONResponse:
        """A row was removed by someone else while this request was changing it."""
        return JSONResponse({"detail": "It was removed while it was being changed."}, status_code=404)

    @app.exception_handler(RequestValidationError)
    async def unreadable(_: Request, error: RequestValidationError) -> JSONResponse:
        """FastAPI's own answer without `input`, which would send a password back."""
        problems = [{k: v for k, v in problem.items() if k != "input"} for problem in error.errors()]
        return JSONResponse({"detail": jsonable_encoder(problems)}, status_code=422)

    @app.exception_handler(ValidationError)
    async def invalid(_: Request, error: ValidationError) -> JSONResponse:
        return JSONResponse({"detail": json.loads(error.json(include_url=False))}, status_code=422)

    @app.exception_handler(RateLimited)
    async def rate_limited(_: Request, error: RateLimited) -> JSONResponse:
        wait = int(error.wait_s) + 1
        return JSONResponse(
            {
                "detail": f"This address reached the limit of {error.limit} per 15 minutes for this kind of "
                f"request. Try again in {wait} s."
            },
            status_code=429,
            headers={"Retry-After": str(wait)},
        )

    return app


app = create_app()
