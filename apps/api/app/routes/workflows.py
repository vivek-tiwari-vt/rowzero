"""Workflows: their settings, starting one, watching it and answering it."""

from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import OwnAi, WorkflowRun, Workspace
from app.routes.deps import Who, limit_forensics
from app.schemas.workflows import (
    WorkflowAnswer,
    WorkflowKind,
    WorkflowOut,
    WorkflowRunOut,
    WorkflowStart,
    WorkflowUpdate,
)
from app.services.access import Viewer, is_owner, is_public, require
from app.services.workflows import REGISTRY
from app.services.workspaces import NotFound, get_owned, get_workspace

router = APIRouter()


async def visible_run(
    session: AsyncSession, run_id: UUID, who: Viewer, answering: bool = False
) -> tuple[WorkflowRun, Workspace]:
    """A run of an own AI must pass on the AI's owner too; a ready-made one can only be looked at."""
    row, workspace = await get_owned(session, WorkflowRun, run_id, who)
    if row.own_ai_id:
        own = await session.get(OwnAi, row.own_ai_id)
        if own is None or not (is_owner(own, who) or (is_public(own) and not answering)):
            raise NotFound(f"Nothing has the id {run_id}.")
    return row, workspace


@router.get("/workspaces/{slug}/workflows")
async def list_workflows(slug: str, request: Request, who: Who) -> list[WorkflowOut]:
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        return await request.app.state.workflows.listing(session, workspace, who)


@router.put("/workspaces/{slug}/workflows/{kind}")
async def change_workflow(
    slug: str, kind: WorkflowKind, body: WorkflowUpdate, request: Request, who: Who
) -> list[WorkflowOut]:
    engine = request.app.state.workflows
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        require(who, "change_rules")
        await engine.update(session, who, workspace, kind, body)
        await session.commit()
        return await engine.listing(session, workspace, who)


@router.post("/workspaces/{slug}/workflows/{kind}/run", status_code=202)
async def run_workflow(
    slug: str, kind: WorkflowKind, body: WorkflowStart, request: Request, who: Who
) -> WorkflowRunOut:
    engine = request.app.state.workflows
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
    require(who, engine.kind_of(kind).permission)
    limit_forensics(request)
    run_id = await engine.start(workspace, kind, "button", who, body)
    async with request.app.state.sessions() as session:
        row, _ = await get_owned(session, WorkflowRun, run_id, who)
        return (await engine.outputs(session, workspace, [row], who))[0]


@router.get("/workspaces/{slug}/workflow-runs")
async def list_runs(slug: str, request: Request, who: Who) -> list[WorkflowRunOut]:
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        return await request.app.state.workflows.runs(session, workspace, who)


@router.get("/workflow-runs/{run_id}")
async def get_run(run_id: UUID, request: Request, who: Who) -> WorkflowRunOut:
    async with request.app.state.sessions() as session:
        row, workspace = await visible_run(session, run_id, who)
        return (await request.app.state.workflows.outputs(session, workspace, [row], who))[0]


@router.post("/workflow-runs/{run_id}/answer")
async def answer_run(run_id: UUID, body: WorkflowAnswer, request: Request, who: Who) -> WorkflowRunOut:
    engine = request.app.state.workflows
    async with request.app.state.sessions() as session:
        row, workspace = await visible_run(session, run_id, who, answering=True)
        if row.kind not in REGISTRY:
            require(who, "train_models")
        else:
            require(who, REGISTRY[row.kind].permission)
        await engine.answer(session, who, row, workspace, body)
        return (await engine.outputs(session, workspace, [row], who))[0]
