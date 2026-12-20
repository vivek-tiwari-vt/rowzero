import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from adapters.tabular_foundation import select_engine
from checkpoint_store import store_from_env
from contracts import ContextSyncResponse, GPUBatchScoreRequest, GPUBatchScoreResponse, GPUContextBundle
from worker import UnknownWorkspace, Worker


def create_app(worker: Worker | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.worker = worker or Worker(
            select_engine(os.environ.get("GPU_EXECUTION_BACKEND", "auto")), store_from_env()
        )
        await run_in_threadpool(app.state.worker.restore)
        yield
        # uvicorn turns SIGTERM (a Spot preemption notice) into this shutdown step.
        await run_in_threadpool(app.state.worker.flush)

    app = FastAPI(title="RowZero GPU worker", version="3.0.0", lifespan=lifespan)

    @app.get("/health")
    async def health(request: Request) -> dict:
        return request.app.state.worker.health()

    @app.post("/context/sync")
    async def sync(bundle: GPUContextBundle, request: Request) -> ContextSyncResponse:
        return await run_in_threadpool(request.app.state.worker.sync, bundle)

    @app.post("/score")
    async def score(batch: GPUBatchScoreRequest, request: Request) -> GPUBatchScoreResponse:
        try:
            return await run_in_threadpool(request.app.state.worker.score, batch)
        except UnknownWorkspace as error:
            raise HTTPException(
                status_code=404,
                detail=f"No context bundle for workspace {error.args[0]!r}. Send one to POST /context/sync first.",
            ) from error

    @app.post("/preemption/simulate")
    async def simulate_preemption(request: Request) -> dict:
        return await run_in_threadpool(request.app.state.worker.simulate_preemption)

    return app


app = create_app()
