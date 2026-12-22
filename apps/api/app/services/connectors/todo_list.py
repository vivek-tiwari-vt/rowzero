"""A task on the team's to-do list. Not connected yet: the text is shown, nothing is sent."""

from app.services.connectors.fix import Fix

APP = "todo_list"
STATE = "needs_key"
DEFAULT_ON = False
DETAIL = "Not connected: needs a Composio key. The message it would get is shown on each order."


def message(fix: Fix) -> tuple[str, str]:
    return f"Change order {fix.order}: {fix.change_list}", f"Problem: {fix.problem}. {fix.figures}"
