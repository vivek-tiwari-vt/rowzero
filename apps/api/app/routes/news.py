"""Official pages found about a business' problems: listing them, answering their offer, and the lookup."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import WebAnswer, WebFind, Workspace
from app.routes.deps import Approver, RuleChanger, Who, limit_forensics
from app.schemas.news import FindOut, LookupOut
from app.services.access import Viewer
from app.services.activity import record
from app.services.automations import add_first_rule
from app.services.web_research import TOPICS, find_out, finds_of, suggestion, web
from app.services.workspaces import Conflict, NotFound, active_policy, get_decision, get_workspace

router = APIRouter()


async def answered(
    session: AsyncSession, who: Viewer, slug: str, find_id: UUID, answer: str
) -> tuple[Workspace, WebFind]:
    """Stores the one answer this business gives to a find. The caller commits."""
    workspace = await get_workspace(session, slug, who)
    find = await session.get(WebFind, find_id)
    policy = await active_policy(session, workspace)
    if (
        find is None
        or find.industry != workspace.industry_template
        or find.problem not in policy.class_definitions
    ):
        raise NotFound(f"Nothing has the id {find_id}.")
    session.add(WebAnswer(workspace_id=workspace.id, find_id=find.id, answer=answer))
    try:
        await session.flush()
    except IntegrityError:
        raise Conflict("This find was already answered.") from None
    return workspace, find


@router.get("/workspaces/{slug}/news")
async def news(slug: str, request: Request, who: Who) -> list[FindOut]:
    """Newest first, at most 20."""
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        policy = await active_policy(session, workspace)
        return await finds_of(session, workspace, list(policy.class_definitions))


@router.post("/workspaces/{slug}/news/{find_id}/accept")
async def accept(slug: str, find_id: UUID, request: Request, who: RuleChanger) -> FindOut:
    """Adds the offered rule before all others."""
    async with request.app.state.sessions() as session:
        workspace, find = await answered(session, who, slug, find_id, "accepted")
        await add_first_rule(session, who, workspace, suggestion(find.problem))
        await session.commit()
        return find_out(find, "accepted")


@router.post("/workspaces/{slug}/news/{find_id}/refuse")
async def refuse(slug: str, find_id: UUID, request: Request, who: RuleChanger) -> FindOut:
    async with request.app.state.sessions() as session:
        workspace, find = await answered(session, who, slug, find_id, "refused")
        record(session, "suggestion_refused", who, workspace, problem=find.problem, site=find.site)
        await session.commit()
        return find_out(find, "refused")


@router.post("/decisions/{decision_id}/lookup")
async def lookup(decision_id: UUID, request: Request, who: Approver) -> LookupOut:
    """Official pages about this order's problem: searched now, or the last day's answer."""
    limit_forensics(request)
    async with request.app.state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
    topic = workspace.industry_template, decision.predicted_class
    if topic not in TOPICS:
        return LookupOut(state="no_topic", searched_at=None, finds=[])
    if not web.client:
        return LookupOut(state="needs_key", searched_at=None, finds=[])
    state, searched_at = await web.search(*topic, datetime.now(UTC))
    async with request.app.state.sessions() as session:
        finds = await finds_of(session, workspace, [decision.predicted_class])
    return LookupOut(state=state, searched_at=searched_at, finds=finds)
