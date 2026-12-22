"""The four outside apps, reached through Composio: which are connected, what may go out, and the one call.

Only the tools in `TOOLS` can be called. Composio does not enforce such a list for direct calls, so this
table is the whole guard: keep the accounts behind the key worthless to anyone else.
"""

import asyncio
import logging
from datetime import datetime, timedelta
from typing import Any, NamedTuple

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models.entities import OutsideCall, StreamDecision, Workspace, WorkspaceRow
from app.schemas.apps import State
from app.schemas.seed import SeedTemplate
from app.services.access import is_public
from app.services.connectors.fix import Refused

URL = "https://backend.composio.dev/api/v3.1"
# The owner types this user ID when connecting each account.
USER = "demo"
CHECK_EVERY_S = 600.0
CHECK_TIMEOUT_S = 5.0
SEND_TIMEOUT_S = 30.0
# Answers that say the app did not get the message. Every other failure may have happened after it did.
NOTHING_SENT = (400, 401, 402, 403, 404, 410, 422, 429)
logger = logging.getLogger(__name__)


class Tool(NamedTuple):
    toolkit: str
    slug: str
    version: str


TOOLS = {
    "order_sheet": Tool("googlesheets", "GOOGLESHEETS_VALUES_UPDATE", "20261218_00"),
    "todo_list": Tool("github", "GITHUB_CREATE_AN_ISSUE", "20261208_00"),
    "calendar": Tool("googlecalendar", "GOOGLECALENDAR_CREATE_EVENT", "20261207_00"),
    "chat": Tool("slack", "SLACK_SEND_MESSAGE", "20261211_01"),
}


class Target(NamedTuple):
    setting: str
    missing: str
    place: str


TARGETS = {
    "order_sheet": Target("order_sheet_id", "a sheet", "sheet"),
    "todo_list": Target("todo_repo", "a list", "to-do list"),
    "calendar": Target("calendar_id", "a calendar", "calendar"),
    "chat": Target("chat_channel", "a channel", "chat"),
}
NO_KEY = "Not connected: needs a Composio key. The message it would get is shown on each order."
NOT_OURS = "Not sent: this order did not come from the demo's own data."
ONLY_DEMOS = "Only the demo businesses send here. The connected accounts belong to this installation, not to your team."


class Withheld(RuntimeError):
    """This order may not leave the machine. The message says why."""


class Unclear(RuntimeError):
    """The message may have arrived, so it is never sent again by itself."""


class Composio:
    """Connection states are kept in memory and refreshed in the background: nothing here makes a caller wait
    for Composio except `send`."""

    def __init__(self) -> None:
        self.settings: Settings | None = None
        self.templates: dict[str, SeedTemplate] = {}
        self.first_line: dict[str, int] = {}
        self.client: httpx.AsyncClient | None = None
        self.task: asyncio.Task | None = None
        self.checked = asyncio.Event()
        self.accounts: dict[str, list[str]] = {}
        self.problem: str | None = None
        self.misses = 0

    def start(
        self,
        settings: Settings,
        templates: list[SeedTemplate],
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.__init__()
        self.settings = settings
        self.templates = {template.slug: template for template in templates}
        line = 2  # line 1 holds the headings
        for template in templates:
            self.first_line[template.slug] = line
            line += len(template.stream)
        key = settings.composio_api_key.get_secret_value()
        if not key:
            self.checked.set()
            return
        self.client = httpx.AsyncClient(base_url=URL, headers={"x-api-key": key}, transport=transport)
        self.task = asyncio.create_task(self._every_ten_minutes())

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
        if self.client:
            await self.client.aclose()
        self.task = self.client = None

    async def _every_ten_minutes(self) -> None:
        while True:
            try:
                await self.check()
            except Exception:
                logger.exception("The connected accounts could not be checked")
            self.checked.set()
            await asyncio.sleep(CHECK_EVERY_S)

    async def check(self) -> None:
        """Asks which accounts are connected."""
        try:
            response = await self.client.get(
                "/connected_accounts",
                params={"user_ids": USER, "statuses": "ACTIVE"},
                timeout=CHECK_TIMEOUT_S,
            )
            if response.status_code in (401, 403):
                self.accounts, self.problem = {}, "Composio refused the key."
                return
            response.raise_for_status()
            found: dict[str, list[str]] = {}
            for item in response.json()["items"]:
                toolkit = str((item.get("toolkit") or {}).get("slug", "")).lower()
                disabled = item.get("is_disabled") or (item.get("auth_config") or {}).get("is_disabled")
                if item.get("status") != "ACTIVE" or disabled:
                    continue
                for app, tool in TOOLS.items():
                    if tool.toolkit == toolkit:
                        found.setdefault(app, []).append(str(item["id"]))
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as error:
            logger.warning("Composio did not answer: %s", type(error).__name__)
            self.misses += 1
            # The last answer stands for one round.
            if self.misses > 1 or not self.checked.is_set():
                self.accounts, self.problem = {}, "Composio does not answer."
            return
        self.accounts, self.problem, self.misses = found, None, 0

    def target(self, app: str) -> str:
        return getattr(self.settings, TARGETS[app].setting) if self.settings else ""

    def is_set_up(self, app: str, workspace: Workspace) -> bool:
        """A key and a target are set and this is a public demo. Says nothing about whether Composio answers."""
        return bool(
            self.client and self.target(app) and is_public(workspace) and workspace.slug in self.templates
        )

    def state(self, app: str, workspace: Workspace) -> State:
        if not is_public(workspace) or (self.templates and workspace.slug not in self.templates):
            return State("needs_key", ONLY_DEMOS)
        if not self.client:
            return State("needs_key", NO_KEY)
        if not self.target(app):
            return State("needs_key", f"Not connected: the owner has not chosen {TARGETS[app].missing}.")
        if self.problem:
            return State("failing", self.problem)
        if not self.checked.is_set():
            return State("needs_key", "Not connected yet: the connection is being checked.")
        match len(self.accounts.get(app, ())):
            case 0:
                return State("needs_key", "Not connected: the account must be connected again.")
            case 1:
                return State("ready", f"Sends to the demo's own {TARGETS[app].place}.")
            case _:
                return State("failing", "Two accounts are connected. Keep one.")

    def account(self, app: str) -> str:
        found = self.accounts.get(app, ())
        if not self.client or not self.target(app) or len(found) != 1:
            raise Refused("The account is not connected.")
        return found[0]

    async def line_of(self, session: AsyncSession, decision: StreamDecision, workspace: Workspace) -> int:
        """The order's line in the sheet. Raises `Withheld` unless every figure and word of its message is our
        own: a visitor can type a row, the price of a fix and a new value."""
        template = self.templates.get(workspace.slug) if is_public(workspace) else None
        if template is None:
            raise Withheld(NOT_OURS)
        row = await session.scalar(
            select(WorkspaceRow).where(
                WorkspaceRow.workspace_id == workspace.id,
                WorkspaceRow.split == "stream",
                WorkspaceRow.external_row_id == decision.external_row_id,
            )
        )
        action = decision.executed_action or decision.recommended_action
        if row is None or row.masked_payload != decision.masked_payload or action is None:
            raise Withheld(NOT_OURS)
        if decision.predicted_class not in template.classes:
            raise Withheld(NOT_OURS)
        options = {
            (lever.column, option.value): option
            for lever in template.controllable_levers
            for option in lever.options
        }
        chosen = [options.get(change) for change in action["changes"].items()]
        if None in chosen:
            raise Withheld(NOT_OURS)
        cost = sum(option.direct_cost_usd for option in chosen) + (
            min(1.0, sum(option.friction_rate for option in chosen)) * decision.value_at_risk_usd
        )
        # The prices may have been typed by a guest, also when they were put back before the approval.
        if abs(cost - action["total_cost_usd"]) > 0.01:
            raise Withheld(NOT_OURS)
        # An order that came again takes the line of the row it repeats.
        return self.first_line[template.slug] + row.position % len(template.stream)

    async def over_limit(self, session: AsyncSession, app: str, by_itself: bool, now: datetime) -> str | None:
        """Why no further try may be made now. What starts by itself may use half of each limit."""
        for limit, window, unit in (
            (self.settings.outside_sends_per_hour, timedelta(hours=1), "an hour"),
            (self.settings.outside_sends_per_day, timedelta(days=1), "a day"),
        ):
            allowed = limit // 2 if by_itself else limit
            tries = await session.scalar(
                select(func.count())
                .select_from(OutsideCall)
                .where(OutsideCall.app == app, OutsideCall.created_at > now - window)
            )
            if tries >= allowed:
                return f"Not sent: the limit of {allowed} tries {unit} for this app is reached."
        return None

    async def execute(self, app: str, account: str, arguments: dict[str, Any]) -> dict[str, Any]:
        """One call of the app's tool; returns its `data`. `Refused` when nothing was sent, else `Unclear`."""
        tool = TOOLS[app]
        body = {
            "connected_account_id": account,
            "user_id": USER,
            "version": tool.version,
            "arguments": arguments,
        }
        unclear = Unclear("No clear answer, so it may have arrived.")
        try:
            response = await self.client.post(
                f"/tools/execute/{tool.slug}", json=body, timeout=SEND_TIMEOUT_S
            )
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            raise Refused("Composio could not be reached.") from None
        except httpx.HTTPError as error:
            logger.warning("A call for %s was cut off: %s", app, type(error).__name__)
            raise unclear from None
        if response.status_code in NOTHING_SENT:
            raise Refused(f"The app refused the message ({response.status_code}).")
        try:
            answer = response.json() if response.status_code == 200 else None
        except ValueError:
            answer = None
        if not isinstance(answer, dict):
            logger.warning("A call for %s was answered with %s", app, response.status_code)
            raise unclear
        logger.info("Composio log %s for %s", answer.get("log_id"), app)
        if answer.get("successful") is False:
            raise Unclear("The app answered with an error. Look there before sending it again.")
        if answer.get("successful") is not True:
            raise unclear
        data = answer.get("data")
        return data if isinstance(data, dict) else {}


outside = Composio()
