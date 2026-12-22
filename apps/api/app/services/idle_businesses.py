"""A guest's own business that nobody opens or changes is removed, the same way the delete button removes one."""

from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import Activity, GuestVisit, OwnAi, Workspace
from app.services.access import SYSTEM, Viewer
from app.services.activity import record, utc
from app.services.gpu_client import GpuClient
from app.services.own_ai import store
from app.services.own_ai.store import Own
from app.services.workspaces import delete_workspace

IDLE_DAYS = 14
# A visit is stored again only after this long, so that reading a page rarely writes.
SEEN_EVERY = timedelta(hours=1)
EndWork = Callable[[str], Awaitable[None]]
GUESTS = (Workspace.owner_guest_hash.is_not(None), Workspace.owner_team_id.is_(None))


async def opened(
    sessions: async_sessionmaker[AsyncSession], now: datetime, *which: ColumnElement[bool]
) -> None:
    """Notes that the business `which` names was opened or used, if it is a guest's own."""
    async with sessions() as session:
        workspace_id = await session.scalar(select(Workspace.id).where(*GUESTS, *which))
        if workspace_id is None:
            return
        visit = await session.scalar(select(GuestVisit).where(GuestVisit.workspace_id == workspace_id))
        if visit is None:
            session.add(GuestVisit(workspace_id=workspace_id, seen_at=now))
        elif now - utc(visit.seen_at) >= SEEN_EVERY:
            visit.seen_at = now
        else:
            return
        # Two pages opening it at once both add the first visit; either one is enough.
        with suppress(IntegrityError):
            await session.commit()


async def remove_business(
    own: Own,
    engine,
    gpu: GpuClient,
    end_work: EndWork,
    session: AsyncSession,
    who: Viewer,
    workspace: Workspace,
) -> None:
    """Removes a business and every database row of it, and has the model worker forget its examples.
    Commits. The caller has checked that `who` may."""
    slug = workspace.slug
    own_ai_ids = list(await session.scalars(select(OwnAi.id).where(OwnAi.workspace_id == workspace.id)))
    files = await store.clear_out(own, engine, session, who, own_ai_ids)
    await session.commit()  # its own sessions, so none is held around them
    await end_work(slug)
    await delete_workspace(session, workspace)
    record(session, "business_removed", who)
    await session.commit()
    await store.forget_files(own, files)
    await gpu.drop(slug)


async def remove_idle(own: Own, engine, gpu: GpuClient, end_work: EndWork, now: datetime) -> None:
    cutoff = now - timedelta(days=IDLE_DAYS)
    async with own.sessions() as session:
        for workspace in list(await session.scalars(select(Workspace).where(*GUESTS))):
            seen = await session.scalar(
                select(GuestVisit.seen_at).where(GuestVisit.workspace_id == workspace.id)
            )
            if seen is None:
                # Added before visits were stored: its 14 days start now.
                session.add(GuestVisit(workspace_id=workspace.id, seen_at=now))
                await session.commit()
                continue
            # What the product does by itself is not somebody changing the business.
            changed = await session.scalar(
                select(func.max(Activity.created_at)).where(
                    Activity.workspace_id == workspace.id, Activity.actor_kind != "system"
                )
            )
            if max(utc(at) for at in (seen, changed) if at) < cutoff:
                await remove_business(own, engine, gpu, end_work, session, SYSTEM, workspace)
