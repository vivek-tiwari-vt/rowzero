"""The model workshop: what can be learned from, the models, which one is live, and the fix plan."""

from uuid import UUID

from fastapi import APIRouter, Request, Response
from pydantic import Field

from app.models.entities import DataVersion, TrainedModel
from app.routes.deps import Who, limit_scores, needs
from app.schemas.profile import Contract
from app.schemas.workshop import (
    DataOut,
    FixPlan,
    GoLive,
    ModelsOut,
    PredictOut,
    PredictRequest,
)
from app.services.access import require
from app.services.scoring import masked
from app.services.workflows.clear_queue import planned
from app.services.workshop import store
from app.services.workspaces import active_policy, get_owned, get_workspace

router = APIRouter()


class FixPlanRequest(Contract):
    budget_usd: float = Field(ge=0, le=100_000)


@router.get("/workspaces/{slug}/data")
async def data(slug: str, request: Request, who: Who) -> DataOut:
    async with request.app.state.sessions() as session:
        return await store.data_out(session, await get_workspace(session, slug, who))


@router.get("/data-versions/{version_id}.csv", response_class=Response)
async def data_csv(version_id: UUID, request: Request, who: Who) -> Response:
    async with request.app.state.sessions() as session:
        version, _ = await get_owned(session, DataVersion, version_id, who)
    return Response(
        store.data_csv(version),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="data-v{version.number}.csv"'},
    )


@router.get("/workspaces/{slug}/models")
async def models(slug: str, request: Request, who: Who) -> ModelsOut:
    async with request.app.state.sessions() as session:
        return await store.models_out(session, await get_workspace(session, slug, who))


@router.post("/workspaces/{slug}/models/live", dependencies=[needs("train_models")])
async def go_live(slug: str, body: GoLive, request: Request, who: Who) -> ModelsOut:
    """Also how a past model is put back."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        await store.go_live(session, who, workspace, body)
        await session.commit()
        return await store.models_out(session, workspace)


@router.post("/models/{model_id}/predict")
async def predict(model_id: UUID, body: PredictRequest, request: Request, who: Who) -> PredictOut:
    """One row, answered by any tested model. Stores nothing."""
    state = request.app.state
    async with state.sessions() as session:
        model, workspace = await get_owned(session, TrainedModel, model_id, who)
        limit_scores(request)
        policy = await active_policy(session, workspace)
        row = masked(body.row, workspace, policy, state.settings.pii_hash_secret.encode())
        return await store.predict(session, workspace, model, row, state.gpu)


@router.post("/workspaces/{slug}/fix-plan")
async def fix_plan(slug: str, body: FixPlanRequest, request: Request, who: Who) -> FixPlan:
    """What a budget would buy from the waiting list. Starts nothing."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        require(who, "approve")
        limit_scores(request)
        return await planned(session, workspace, body.budget_usd)
