"""A reminder in the team's calendar. Sent through Composio when it is connected, else only shown."""

from datetime import timedelta

from app.models.entities import Delivery
from app.services.activity import utc
from app.services.connectors.fix import Fix

APP = "calendar"
DEFAULT_ON = False


def message(fix: Fix) -> tuple[str, str]:
    return (
        f"Check order {fix.order}",
        f"Check that {fix.change_list} was done for order {fix.order}. {fix.figures}"
        " One day after the fix starts, for 30 minutes (UTC).",
    )


def arguments(delivery: Delivery, target: str, line: int) -> dict:
    """The last three settings keep it from mailing anyone, making a meeting room or naming a guest."""
    start = (utc(delivery.created_at) + timedelta(days=1)).replace(minute=0, second=0, microsecond=0)
    return {
        "calendar_id": target,
        "summary": delivery.title,
        "description": delivery.body,
        "start_datetime": start.strftime("%Y-%m-%dT%H:%M:%S"),
        "timezone": "UTC",
        "event_duration_minutes": 30,
        "send_updates": "none",
        "create_meeting_room": False,
        "exclude_organizer": True,
    }


def link(data: dict, target: str, line: int) -> None:
    return None
