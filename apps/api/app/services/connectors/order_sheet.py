"""A row in the team's order sheet. Not connected yet: the text is shown, nothing is sent."""

from app.services.connectors.fix import Fix

APP = "order_sheet"
STATE = "needs_key"
DEFAULT_ON = False
DETAIL = "Not connected: needs a Composio key. The message it would get is shown on each order."


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Row for order {fix.order}",
        f"{fix.business} | {fix.order} | {fix.problem} | {fix.change_list} | "
        f"{fix.cost_usd:.2f} | {fix.at_stake_usd:.2f} | {fix.worth_usd:.2f}",
    )
