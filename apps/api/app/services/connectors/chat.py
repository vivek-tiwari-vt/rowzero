"""A message in the team's chat. Not connected yet: the text is shown, nothing is sent."""

from app.services.connectors.fix import Fix

APP = "chat"
STATE = "needs_key"
DEFAULT_ON = False
DETAIL = "Not connected: needs a Composio key. The message it would get is shown on each order."


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Fix started for order {fix.order}",
        f"{fix.business}: order {fix.order} looks like {fix.problem}. Change {fix.change_list}. {fix.figures}",
    )
