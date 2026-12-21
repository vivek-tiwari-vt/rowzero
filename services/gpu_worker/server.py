import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from adapters.tabular_foundation import select_engine
from checkpoint_store import store_from_env
from contracts import ContextSyncResponse, GPUBatchScoreRequest, GPUBatchScoreResponse, GPUContextBundle
from worker import StaleContext, UnknownWorkspace, Worker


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

    @app.get("/health")
    async def health(request: Request) -> dict:
        return request.app.state.worker.health()

    @app.post("/context/sync")
    async def sync(bundle: GPUContextBundle, request: Request, persist: bool = True) -> ContextSyncResponse:
        return await run_in_threadpool(request.app.state.worker.sync, bundle, persist)

    @app.post("/score")
    async def score(batch: GPUBatchScoreRequest, request: Request) -> GPUBatchScoreResponse:
        try:
            return await run_in_threadpool(request.app.state.worker.score, batch)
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

    @app.post("/preemption/simulate")
    async def simulate_preemption(request: Request) -> dict:
        return await run_in_threadpool(request.app.state.worker.simulate_preemption)

    return app


app = create_app()
