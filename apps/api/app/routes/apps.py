"""Connected apps, what was sent to them, and the practice order system."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy import select
from sqlalchemy.dialects import postgresql, sqlite

from app.models.entities import ConnectedApp, Delivery, PracticeOrder
from app.routes.deps import Approver, Connector, Who
from app.schemas.apps import AppOut, AppSwitch, DeliveryOut, PracticeOrderOut
from app.services import deliveries
from app.services.activity import record, utc
from app.services.connectors import SENDERS
from app.services.connectors.status import apps_of
from app.services.trace_export import exporter
from app.services.web_research import web
from app.services.workspaces import Conflict, NotFound, get_owned, get_workspace

RECENT = 100
router = APIRouter()


async def listed(request: Request, session, workspace) -> list[AppOut]:
    state = request.app.state
    parts = await state.health.parts(session, datetime.now(UTC))
    return await apps_of(
        session,
        workspace,
        parts,
        state.settings.is_nebius_connected,
        state.gpu.engine,
        await web.state(session, workspace),
        exporter.state(),
    )


@router.get("/workspaces/{slug}/apps")
async def list_apps(slug: str, request: Request, who: Who) -> list[AppOut]:
    async with request.app.state.sessions() as session:
        return await listed(request, session, await get_workspace(session, slug, who))


@router.put("/workspaces/{slug}/apps/{app}")
async def switch_app(slug: str, app: str, body: AppSwitch, request: Request, who: Connector) -> AppOut:
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        before = {out.app: out for out in await listed(request, session, workspace)}
        if app not in before:
            raise NotFound(f"There is no app called {app!r}.")
        if app not in SENDERS:
            raise Conflict("This part cannot be switched off.")
        if before[app].is_on != body.is_on:
            # One statement, so two first switches at once do not both insert.
            dialect = postgresql if session.bind.dialect.name == "postgresql" else sqlite
            await session.execute(
                dialect.insert(ConnectedApp)
                .values(workspace_id=workspace.id, app=app, is_on=body.is_on)
                .on_conflict_do_update(index_elements=["workspace_id", "app"], set_={"is_on": body.is_on})
            )
            record(session, "app_switched", who, workspace, app=app, is_on=body.is_on)
            await session.commit()
        return next(out for out in await listed(request, session, workspace) if out.app == app)


@router.get("/workspaces/{slug}/deliveries")
async def list_deliveries(slug: str, request: Request, who: Who) -> list[DeliveryOut]:
    """The 100 newest."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        found = await session.scalars(
            select(Delivery)
            .where(Delivery.workspace_id == workspace.id)
            .order_by(Delivery.created_at.desc(), Delivery.id)
            .limit(RECENT)
        )
        return [deliveries.delivery_out(row, row.payload["order"]) for row in found]


@router.post("/deliveries/{delivery_id}/retry")
async def retry(delivery_id: UUID, request: Request, who: Approver) -> DeliveryOut:
    state = request.app.state
    async with state.sessions() as session:
        delivery, workspace = await get_owned(session, Delivery, delivery_id, who)
        if workspace.is_stopped:
            raise Conflict("Stop is pressed for this business. Release it before sending again.")
        await deliveries.reopen(session, delivery)
        await session.commit()
    await state.sender.send([delivery_id])
    async with state.sessions() as session:
        delivery, _ = await get_owned(session, Delivery, delivery_id, who)
        return deliveries.delivery_out(delivery, delivery.payload["order"])


@router.get("/workspaces/{slug}/practice-orders")
async def practice_orders(slug: str, request: Request, who: Who) -> list[PracticeOrderOut]:
    """The 100 last changed."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        found = await session.scalars(
            select(PracticeOrder)
            .where(PracticeOrder.workspace_id == workspace.id)
            .order_by(PracticeOrder.updated_at.desc(), PracticeOrder.external_row_id)
            .limit(RECENT)
        )
        return [
            PracticeOrderOut(
                external_row_id=row.external_row_id, changes=row.changes, updated_at=utc(row.updated_at)
            )
            for row in found
        ]
