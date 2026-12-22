"""A task on the team's to-do list. Sent through Composio when it is connected, else only shown."""

from app.models.entities import Delivery
from app.services.connectors.fix import Fix

APP = "todo_list"
DEFAULT_ON = False


def message(fix: Fix) -> tuple[str, str]:
    return f"Change order {fix.order}: {fix.change_list}", f"Problem: {fix.problem_name}. {fix.figures}"


def arguments(delivery: Delivery, target: str, line: int) -> dict:
    owner, repo = target.split("/")
    return {"owner": owner, "repo": repo, "title": delivery.title, "body": delivery.body}


def link(data: dict, target: str, line: int) -> str:
    """The issue, when the answer names one in our repository; the answer's shape is not documented."""
    issues = f"https://github.com/{target}/issues"
    found = data.get("html_url")
    return found if isinstance(found, str) and found.startswith(f"{issues}/") else issues
