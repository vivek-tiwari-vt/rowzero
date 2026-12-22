"""What is being paid for, and stopping all of it."""

from fastapi import APIRouter, Request

from app.routes.deps import Who
from app.schemas.own_ai import Spending
from app.services.own_ai import spending

router = APIRouter()


@router.get("/spending")
async def get_spending(request: Request, who: Who) -> Spending:
    async with request.app.state.own.sessions() as session:
        return await spending.spending(request.app.state.own, session, who)


@router.post("/spending/stop-all")
async def stop_all(request: Request, who: Who) -> Spending:
    await spending.stop_all(request.app.state.own, who)
    return await get_spending(request, who)
