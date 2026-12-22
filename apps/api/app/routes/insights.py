"""The figures behind the charts, "why", and the read-only tools of written screens."""

from fastapi import APIRouter, Request

from app.routes.deps import Who, limit_scores
from app.routes.workspaces import pii_key
from app.schemas.insights import QUERY_TOOLS, Insights, QueryResult, Why, WhyRequest
from app.services import insights, query_tools
from app.services.scoring import masked
from app.services.tracing import recorder
from app.services.workshop.live import scorer_for
from app.services.workspaces import NotFound, active_policy, get_workspace

router = APIRouter(prefix="/workspaces")


@router.get("/{slug}/insights")
async def figures(slug: str, request: Request, who: Who) -> Insights:
    """Everything the charts draw, over every stored decision."""
    async with request.app.state.sessions() as session:
        return await insights.insights(session, await get_workspace(session, slug, who))


@router.post("/{slug}/why")
async def why(slug: str, body: WhyRequest, request: Request, who: Who) -> Why:
    """The chance of trouble if each value alone were the usual one. Stores nothing."""
    limit_scores(request)
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        policy = await active_policy(session, workspace)
        scorer, bundle = await scorer_for(session, workspace, policy, state.gpu)
        usual = await insights.usual_in(session, workspace, policy)
    return await insights.why(scorer, bundle, masked(body.row, workspace, policy, pii_key(request)), usual)


@router.get("/{slug}/query/{tool}")
async def query(slug: str, tool: str, request: Request, who: Who) -> QueryResult:
    """One tool of QUERY_TOOLS with its parameters in the query string. Read only."""
    if tool == "steps":
        # Before the session: a flush needs a second connection, and waiting requests would hold them all.
        await recorder.flush()
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        if tool not in QUERY_TOOLS:
            raise NotFound(f"There is no tool {tool!r}. Tools: {', '.join(QUERY_TOOLS)}.")
        wanted = QUERY_TOOLS[tool].model_validate(dict(request.query_params))
        return await query_tools.answer(session, who, workspace, wanted)
