"""Reading the record: activity, notifications, runs, "Behind the scenes" and the health of each part."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import AfterValidator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Span, StreamDecision, Workspace
from app.routes.deps import viewer
from app.schemas.record import (
    ActivityKind,
    ActivityPage,
    NotificationList,
    ObservabilityOverview,
    PartOut,
    RunOut,
)
from app.services import activity, observability
from app.services.access import Viewer, can_see
from app.services.tracing import recorder
from app.services.workspaces import NotFound

router = APIRouter()

Who = Annotated[Viewer, Depends(viewer)]
Kinds = Annotated[list[ActivityKind] | None, Query()]


def in_utc(moment: datetime) -> datetime:
    try:
        return activity.utc(moment)
    except OverflowError as error:
        raise ValueError("The time is outside the years 1 to 9999 once it is read as UTC.") from error


Moment = Annotated[datetime, AfterValidator(in_utc)]


async def seen_workspace(session: AsyncSession, slug: str | None, who: Viewer) -> Workspace | None:
    if slug is None:
        return None
    workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if workspace is None or not can_see(workspace, who):
        raise NotFound(f"No workspace has the slug {slug!r}. GET /api/v1/workspaces lists them.")
    return workspace


@router.get("/activity")
async def activity_page(
    request: Request,
    who: Who,
    workspace: str | None = None,
    kind: Kinds = None,
    before: Moment | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> ActivityPage:
    async with request.app.state.sessions() as session:
        business = await seen_workspace(session, workspace, who)
        return await activity.page(session, who, limit, business, kind and tuple(kind), before)


@router.get("/activity.csv", response_class=Response)
async def activity_csv(
    request: Request,
    who: Who,
    workspace: str | None = None,
    kind: Kinds = None,
    before: Moment | None = None,
) -> Response:
    async with request.app.state.sessions() as session:
        business = await seen_workspace(session, workspace, who)
        text = await activity.as_csv(session, who, business, kind and tuple(kind), before)
    return Response(
        text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="activity.csv"'},
    )


@router.get("/notifications")
async def notifications(request: Request, who: Who, since: Moment | None = None) -> NotificationList:
    async with request.app.state.sessions() as session:
        return await activity.notifications(session, who, since)


@router.post("/notifications/seen")
async def notifications_seen(request: Request, who: Who) -> NotificationList:
    async with request.app.state.sessions() as session:
        return await activity.mark_seen(session, who)


async def found_run(session: AsyncSession, who: Viewer, trace_id: str) -> RunOut:
    run = await observability.run_of(session, who, trace_id)
    if run is None:
        raise NotFound("No run is stored there. Steps are kept for 7 days.")
    return run


@router.get("/runs/{trace_id}")
async def run(trace_id: str, request: Request, who: Who) -> RunOut:
    await recorder.flush()
    async with request.app.state.sessions() as session:
        return await found_run(session, who, trace_id)


@router.get("/decisions/{decision_id}/run")
async def decision_run(decision_id: UUID, request: Request, who: Who) -> RunOut:
    """The run that checked this order."""
    await recorder.flush()
    async with request.app.state.sessions() as session:
        decision = await session.get(StreamDecision, decision_id)
        workspace = decision and await session.get(Workspace, decision.workspace_id)
        if decision is None or not can_see(workspace, who):
            raise NotFound(f"No decision has the id {decision_id}.")
        trace_id = decision.trace_id or await session.scalar(
            select(Span.trace_id)
            .where(Span.decision_id == decision_id, Span.name == "check_order")
            .order_by(Span.started_at.desc())
            .limit(1)
        )
        return await found_run(session, who, trace_id or "")


@router.get("/observability")
async def observe(
    request: Request,
    who: Who,
    hours: Annotated[int, Query(ge=1, le=168)] = 24,
    workspace: str | None = None,
) -> ObservabilityOverview:
    await recorder.flush()
    async with request.app.state.sessions() as session:
        business = await seen_workspace(session, workspace, who)
        return await observability.overview(session, who, hours, business)


@router.get("/parts")
async def parts(request: Request) -> list[PartOut]:
    async with request.app.state.sessions() as session:
        return await request.app.state.health.parts(session, datetime.now(UTC))
