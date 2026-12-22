"""A reminder in the team's calendar. Not connected yet: the text is shown, nothing is sent."""

from app.services.connectors.fix import Fix

APP = "calendar"
STATE = "needs_key"
DEFAULT_ON = False
DETAIL = "Not connected: needs a Composio key. The message it would get is shown on each order."


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Check order {fix.order}",
        f"Check that {fix.change_list} was done for order {fix.order}. {fix.figures}",
    )
