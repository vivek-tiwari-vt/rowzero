import hmac
import logging
import os
import re
import threading
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from adapters.tabular_foundation import select_engine
from checkpoint_store import store_from_env
from contracts import (
    ContextSyncResponse,
    FitPredictRequest,
    FitPredictResponse,
    GPUBatchScoreRequest,
    GPUBatchScoreResponse,
    GPUContextBundle,
)
from worker import Overdue, StaleContext, TlpClassLimit, UnknownWorkspace, Worker

TRACE_ID = re.compile(r"[0-9a-f]{32}")
logger = logging.getLogger("uvicorn.error")


def give_up_at(request: Request) -> float | None:
    """When the caller stops waiting (`time.monotonic` seconds), from `X-Wait-S`; None if it does not say."""
    try:
        wait = float(request.headers.get("x-wait-s", ""))
    except ValueError:
        return None
    return time.monotonic() + wait if 0 < wait < threading.TIMEOUT_MAX else None


def create_app(worker: Worker | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if app.state.worker is None:
            app.state.worker = Worker(
                select_engine(os.environ.get("GPU_EXECUTION_BACKEND", "auto")), store_from_env()
            )
        await run_in_threadpool(app.state.worker.restore)
        yield
        # uvicorn turns SIGTERM (a Spot preemption notice) into this shutdown step.
        await run_in_threadpool(app.state.worker.flush)

    app = FastAPI(title="RowZero GPU worker", version="3.0.0", lifespan=lifespan)
    app.state.worker = worker

    token = os.environ.get("WORKER_TOKEN", "")

    @app.middleware("http")
    async def require_token(request: Request, call_next):
        """With WORKER_TOKEN set, every route but /health needs it."""
        sent = request.headers.get("authorization", "").encode()
        if (
            token
            and request.url.path != "/health"
            and not hmac.compare_digest(sent, f"Bearer {token}".encode())
        ):
            return JSONResponse({"detail": "The worker needs its token."}, status_code=401)
        return await call_next(request)

    @app.middleware("http")
    async def log_trace_id(request: Request, call_next):
        started = time.perf_counter()
        response = await call_next(request)
        trace_id = request.headers.get("x-trace-id", "")
        if TRACE_ID.fullmatch(trace_id):
            ms = (time.perf_counter() - started) * 1000
            logger.info(
                "trace_id=%s path=%s status=%s ms=%.1f", trace_id, request.url.path, response.status_code, ms
            )
        return response

    @app.exception_handler(Overdue)
    async def overdue(request: Request, error: Overdue) -> JSONResponse:
        return JSONResponse(
            {"detail": "The worker was busy until the caller stopped waiting, so nothing was done."},
            status_code=503,
        )

    @app.exception_handler(TlpClassLimit)
    async def too_many_labels(request: Request, error: TlpClassLimit) -> JSONResponse:
        return JSONResponse(
            {"detail": str(error)}, status_code=422, headers={"X-RowZero-Error": "tlp_class_limit"}
        )

    @app.get("/health")
    async def health(request: Request) -> dict:
        return request.app.state.worker.health()

    @app.post("/context/sync")
    async def sync(bundle: GPUContextBundle, request: Request, persist: bool = True) -> ContextSyncResponse:
        return await run_in_threadpool(request.app.state.worker.sync, bundle, persist, give_up_at(request))

    @app.get("/context")
    async def held(request: Request) -> list[str]:
        return await run_in_threadpool(request.app.state.worker.held)

    @app.delete("/context/{workspace_id}", status_code=204)
    async def drop(workspace_id: str, request: Request) -> None:
        await run_in_threadpool(request.app.state.worker.drop, workspace_id)

    @app.post("/score")
    async def score(batch: GPUBatchScoreRequest, request: Request) -> GPUBatchScoreResponse:
        try:
            return await run_in_threadpool(request.app.state.worker.score, batch, give_up_at(request))
        except UnknownWorkspace as error:
            raise HTTPException(
                status_code=404,
                detail=f"No context bundle for workspace {error.args[0]!r}. Send one to POST /context/sync first.",
            ) from error
        except StaleContext as error:
            raise HTTPException(
                status_code=409,
                detail=f"Workspace {error.args[0]!r} is served from a different bundle than the one requested. "
                "Send the current bundle to POST /context/sync and score again.",
            ) from error

    @app.post("/fit-predict")
    async def fit_predict(body: FitPredictRequest, request: Request) -> FitPredictResponse:
        return await run_in_threadpool(request.app.state.worker.fit_predict, body, give_up_at(request))

    @app.post("/preemption/simulate")
    async def simulate_preemption(request: Request) -> dict:
        return await run_in_threadpool(request.app.state.worker.simulate_preemption)

    return app


app = create_app()
