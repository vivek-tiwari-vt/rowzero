"""The one registry of apps a fix can be sent to. Each module has APP, STATE, DEFAULT_ON, DETAIL and
`message`; a module whose STATE is "ready" also has `send`, which raises `Refused` when nothing was sent."""

from app.services.connectors import calendar, chat, order_sheet, practice_orders, todo_list
from app.services.connectors.fix import Fix, Refused

SENDERS = {module.APP: module for module in (practice_orders, order_sheet, todo_list, calendar, chat)}

__all__ = ["SENDERS", "Fix", "Refused"]
