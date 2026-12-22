"""The order system built into the demo: a sent fix changes the order kept here."""

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Delivery, PracticeOrder
from app.services.connectors.fix import Fix, Refused

APP = "practice_orders"
STATE = "ready"
DEFAULT_ON = True
DETAIL = "Built into the demo. A sent fix changes the order here."


def message(fix: Fix) -> tuple[str, str]:
    return f"Change order {fix.order}", f"Set {fix.change_list}. {fix.figures}"


async def send(session: AsyncSession, delivery: Delivery) -> None:
    """Writes in the caller's transaction, so an error means nothing was changed."""
    order = delivery.payload["order"]
    try:
        stored = await session.scalar(
            select(PracticeOrder).where(
                PracticeOrder.workspace_id == delivery.workspace_id, PracticeOrder.external_row_id == order
            )
        )
        if stored is None:
            stored = PracticeOrder(workspace_id=delivery.workspace_id, external_row_id=order, changes={})
            session.add(stored)
        stored.changes = stored.changes | delivery.payload["changes"]
        await session.flush()
    except SQLAlchemyError as error:
        raise Refused("The practice order could not be saved.") from error
