"""A row in the team's order sheet. Sent through Composio when it is connected, else only shown."""

from app.models.entities import Delivery
from app.services.connectors.fix import Fix

APP = "order_sheet"
DEFAULT_ON = False


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Row for order {fix.order}",
        f"{fix.business} | {fix.order} | {fix.problem_name} | {fix.change_list} | "
        f"{fix.cost_usd:.2f} | {fix.at_stake_usd:.2f} | {fix.worth_usd:.2f}",
    )


def arguments(delivery: Delivery, target: str, line: int) -> dict:
    """The order's own line is written over, so sending twice changes nothing. RAW: no cell is a formula."""
    return {
        "spreadsheet_id": target,
        "range": f"A{line}:G{line}",
        "values": [delivery.body.split(" | ")],
        "value_input_option": "RAW",
        "auto_expand_sheet": True,
    }


def link(data: dict, target: str, line: int) -> str:
    return f"https://docs.google.com/spreadsheets/d/{target}/edit#gid=0&range=A{line}"
