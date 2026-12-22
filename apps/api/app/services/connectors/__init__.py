"""The one registry of apps a fix can be sent to. Each module has APP, DEFAULT_ON and `message`. The practice
orders also have STATE, DETAIL and `send`; the others, reached through Composio, have `arguments` and `link`."""

from app.models.entities import Workspace
from app.schemas.apps import State
from app.services.connectors import calendar, chat, order_sheet, practice_orders, todo_list
from app.services.connectors.composio import TOOLS, Unclear, Withheld, outside
from app.services.connectors.fix import Fix, Refused

SENDERS = {module.APP: module for module in (practice_orders, order_sheet, todo_list, calendar, chat)}


def state_of(app: str, workspace: Workspace) -> State:
    """An app's state for this business and why, from memory: no request is made."""
    if app in TOOLS:
        return outside.state(app, workspace)
    return State(practice_orders.STATE, practice_orders.DETAIL)


__all__ = ["SENDERS", "TOOLS", "Fix", "Refused", "Unclear", "Withheld", "outside", "state_of"]
