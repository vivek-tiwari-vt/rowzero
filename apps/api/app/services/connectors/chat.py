"""A message in the team's chat. Sent through Composio when it is connected, else only shown."""

from app.models.entities import Delivery
from app.services.connectors.fix import Fix

APP = "chat"
DEFAULT_ON = False


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Fix started for order {fix.order}",
        f"{fix.business}: order {fix.order} looks like {fix.problem_name}. Change {fix.change_list}. {fix.figures}",
    )


def arguments(delivery: Delivery, target: str, line: int) -> dict:
    return {"channel": target, "markdown_text": f"{delivery.title}\n{delivery.body}"}


def link(data: dict, target: str, line: int) -> None:
    return None
