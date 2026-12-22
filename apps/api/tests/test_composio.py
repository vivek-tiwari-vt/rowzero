"""The four outside apps: what a visitor sees, the exact call, what never leaves, retries and limits.

`FakeComposio` stands in for the far end of the network only.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx
import pytest
from hypothesis import HealthCheck, given
from hypothesis import settings as hypothesis_settings
from hypothesis import strategies as st
from pydantic import SecretStr
from sqlalchemy import func, select, update
from test_access import add_business, browser, sign_up

from app.config import Settings
from app.models.entities import OutsideCall, Span, StreamDecision, Workspace
from app.schemas.seed import SeedTemplate
from app.services.connectors import outside
from app.services.connectors.composio import TOOLS
from app.services.deliveries import Sender
from app.services.gpu_client import GpuClient
from app.services.tracing import recorder
from conftest import Api, running, tier

V1 = "/api/v1"
DEMO = "fintech_checkout"
BASE = f"{V1}/workspaces/{DEMO}"
APPS = ("order_sheet", "todo_list", "calendar", "chat")
KEYS = {
    "composio_api_key": SecretStr("ck_test"),
    "order_sheet_id": "sheet123",
    "todo_repo": "demo-owner/demo-repo",
    "calendar_id": "cal@group.test",
    "chat_channel": "C123",
}
RULE = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}


def account(toolkit: str, **more: Any) -> dict[str, Any]:
    return {"id": f"ca_secret_{toolkit}", "status": "ACTIVE", "toolkit": {"slug": toolkit}} | more


@dataclass
class FakeComposio:
    accounts: list[dict[str, Any]] = field(
        default_factory=lambda: [account(tool.toolkit) for tool in TOOLS.values()]
    )
    account_status: int = 200
    # What a tool call gets: a response, an exception to raise, or None for success.
    reply: Any = None
    gate: asyncio.Event | None = None
    requests: list[httpx.Request] = field(default_factory=list)

    @property
    def calls(self) -> list[httpx.Request]:
        return [r for r in self.requests if r.method == "POST"]

    async def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.gate:
            await self.gate.wait()
        if request.method == "GET":
            body = {"items": self.accounts, "secret": "COMPOSIO-WORDS"}
            return httpx.Response(self.account_status, json=body)
        if isinstance(self.reply, Exception):
            raise self.reply
        done = {"data": {}, "error": None, "successful": True, "log_id": "log_1"}
        return self.reply or httpx.Response(200, json=done)


@asynccontextmanager
async def connected(
    settings: Settings, gpu: GpuClient, fake: FakeComposio, wait: bool = True, **more: Any
) -> AsyncIterator[Api]:
    configured = settings.model_copy(update=KEYS | more)
    async with running(configured, gpu, outside=httpx.MockTransport(fake.handle)) as api:
        if wait:
            await outside.checked.wait()
        yield api


@pytest.fixture
def fake() -> FakeComposio:
    return FakeComposio()


@pytest.fixture
async def api_apps(settings: Settings, gpu: GpuClient, fake: FakeComposio) -> AsyncIterator[Api]:
    async with connected(settings, gpu, fake) as api:
        yield api


def demo_of(templates: list[SeedTemplate]) -> SeedTemplate:
    return next(t for t in templates if t.slug == DEMO)


async def switch_on(api: Api, *apps: str) -> None:
    for app in apps or APPS:
        assert (await api.client.put(f"{BASE}/apps/{app}", json={"is_on": True})).status_code == 200


async def score(api: Api, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    reply = await api.client.post(f"{BASE}/score", json={"rows": rows})
    assert reply.status_code == 200, reply.text
    return reply.json()["decisions"]


async def waiting(api: Api, templates: list[SeedTemplate], count: int = 40) -> list[dict[str, Any]]:
    decisions = await score(api, demo_of(templates).stream[:count])
    return [d for d in decisions if d["execution_status"] == "awaiting_approval"]


async def approve(api: Api, decision: dict[str, Any]) -> None:
    reply = await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})
    assert reply.status_code == 200, reply.text


async def sent(api: Api) -> None:
    await asyncio.gather(*api.app.state.sender.tasks.values())


async def deliveries(api: Api, app: str) -> list[dict[str, Any]]:
    """Newest first."""
    return [d for d in (await api.client.get(f"{BASE}/deliveries")).json() if d["app"] == app]


async def apps(api: Api, slug: str = DEMO) -> dict[str, dict[str, Any]]:
    return {a["app"]: a for a in (await api.client.get(f"{V1}/workspaces/{slug}/apps")).json()}


async def tries(api: Api, app: str) -> int:
    async with api.app.state.sessions() as session:
        return await session.scalar(
            select(func.count()).select_from(OutsideCall).where(OutsideCall.app == app)
        )


async def earlier_tries(api: Api, app: str, count: int, ago: timedelta) -> None:
    async with api.app.state.sessions() as session:
        at = datetime.now(UTC) - ago
        session.add_all(OutsideCall(app=app, created_at=at) for _ in range(count))
        await session.commit()


def no_waiting(api: Api) -> list[float]:
    """The sender's waits are noted instead of slept."""
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    api.app.state.sender.sleep = sleep
    return waits


async def test_without_a_key_nothing_is_asked_and_the_screen_says_so(
    settings: Settings, gpu: GpuClient, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    async with running(settings, gpu, outside=httpx.MockTransport(fake.handle)) as api:
        await switch_on(api)
        decision = (await waiting(api, templates))[0]
        await approve(api, decision)
        listed = await apps(api)
        for app in APPS:
            assert listed[app]["state"] == "needs_key"
            assert listed[app]["detail"].startswith("Not connected: needs a Composio key.")
            [delivery] = await deliveries(api, app)
            assert delivery["status"] == "not_connected"
        assert listed["web_research"]["detail"] == "Not connected: needs a Tavily key."
        assert listed["tracing_export"]["detail"] == "Not connected: needs Nebius Tracing."
        assert (await apps(api, "clinical_readmission"))["web_research"]["state"] == "off"
    assert fake.requests == []


async def test_before_the_first_check_a_message_waits_and_no_request_waits_for_composio(
    settings: Settings, gpu: GpuClient, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    fake.gate = asyncio.Event()
    async with connected(settings, gpu, fake, wait=False) as api:
        await switch_on(api, "chat")
        decision = (await waiting(api, templates))[0]
        async with asyncio.timeout(5):
            listed = await apps(api)
            shown = (await api.client.get(f"{V1}/decisions/{decision['id']}/messages")).json()
            await approve(api, decision)
            await api.app.state.heartbeat.beat(datetime.now(UTC))
        assert listed["chat"]["state"] == "needs_key"
        assert listed["chat"]["detail"] == "Not connected yet: the connection is being checked."
        assert next(m for m in shown if m["app"] == "chat")["state"] == "needs_key"
        [delivery] = await deliveries(api, "chat")
        assert (delivery["status"], delivery["attempts"]) == ("waiting", 0)
        assert len(fake.requests) <= 1 and not fake.calls
        fake.gate.set()
        await sent(api)
        assert (await deliveries(api, "chat"))[0]["status"] == "sent"
        assert len(fake.calls) == 1


async def test_with_no_account_a_message_fails_after_its_repeats_without_a_call(
    settings: Settings, gpu: GpuClient, templates: list[SeedTemplate]
) -> None:
    fake = FakeComposio(accounts=[])
    async with connected(settings, gpu, fake) as api:
        waits = no_waiting(api)
        await switch_on(api, "chat")
        await approve(api, (await waiting(api, templates))[0])
        await sent(api)
        [delivery] = await deliveries(api, "chat")
        assert (delivery["status"], delivery["attempts"], waits) == ("failed", 4, [1, 4, 16])
        assert not fake.calls and await tries(api, "chat") == 0


@pytest.mark.parametrize(
    ("accounts", "status", "state", "detail"),
    [
        ([account("SLACK")], 200, "ready", "Sends to the demo's own chat."),
        ([], 200, "needs_key", "Not connected: the account must be connected again."),
        (
            [account("slack"), account("slack")],
            200,
            "failing",
            "Two accounts are connected. Keep one.",
        ),
        (
            [account("slack", is_disabled=True)],
            200,
            "needs_key",
            "Not connected: the account must be connected again.",
        ),
        (
            [account("slack", auth_config={"is_disabled": True})],
            200,
            "needs_key",
            "Not connected: the account must be connected again.",
        ),
        ([], 401, "failing", "Composio refused the key."),
        ([], 500, "failing", "Composio does not answer."),
    ],
)
async def test_the_state_says_what_the_check_found(
    settings: Settings,
    gpu: GpuClient,
    accounts: list,
    status: int,
    state: str,
    detail: str,
) -> None:
    fake = FakeComposio(accounts=accounts, account_status=status)
    async with connected(settings, gpu, fake) as api:
        await switch_on(api, "chat")
        chat = (await apps(api))["chat"]
        assert (chat["state"], chat["detail"]) == (state, detail)
        said = (await api.client.get(f"{BASE}/apps")).text
        assert "ca_secret" not in said and "COMPOSIO-WORDS" not in said
    [check] = fake.requests
    assert str(check.url) == (
        "https://backend.composio.dev/api/v3.1/connected_accounts?user_ids=demo&statuses=ACTIVE"
    )
    assert check.headers["x-api-key"] == "ck_test"


async def test_a_target_the_owner_has_not_chosen_is_said_and_gets_nothing(
    settings: Settings, gpu: GpuClient, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    async with connected(settings, gpu, fake, chat_channel="") as api:
        await switch_on(api, "chat")
        chat = (await apps(api))["chat"]
        assert (chat["state"], chat["detail"]) == (
            "needs_key",
            "Not connected: the owner has not chosen a channel.",
        )
        await approve(api, (await waiting(api, templates))[0])
        assert (await deliveries(api, "chat"))[0]["status"] == "not_connected"
        assert not fake.calls


async def test_one_lost_check_keeps_the_last_state_for_a_round(api_apps: Api, fake: FakeComposio) -> None:
    fake.account_status = 500
    await outside.check()
    assert (await apps(api_apps))["chat"]["state"] == "off"
    await outside.check()
    assert (await apps(api_apps))["chat"]["detail"] == "Composio does not answer."


async def test_each_app_gets_the_text_that_was_shown(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps)
    decision = (await waiting(api_apps, templates))[0]
    path = f"{V1}/decisions/{decision['id']}/messages"
    shown = {m["app"]: m for m in (await api_apps.client.get(path)).json()}
    assert all(shown[app]["why"] is None and shown[app]["state"] == "ready" for app in APPS)
    await approve(api_apps, decision)
    await sent(api_apps)

    calls = {str(r.url).rsplit("/", 1)[1]: json.loads(r.content) for r in fake.calls}
    assert set(calls) == {tool.slug for tool in TOOLS.values()} and len(fake.calls) == 4
    for request in fake.calls:
        assert str(request.url).startswith("https://backend.composio.dev/api/v3.1/tools/execute/")
        assert request.headers["x-api-key"] == "ck_test"
    for app, tool in TOOLS.items():
        body = calls[tool.slug]
        assert (body["user_id"], body["version"]) == ("demo", tool.version)
        assert body["connected_account_id"] == f"ca_secret_{tool.toolkit}"
        [delivery] = await deliveries(api_apps, app)
        assert (delivery["status"], delivery["last_error"]) == ("sent", None)
        assert (delivery["title"], delivery["body"]) == (shown[app]["title"], shown[app]["body"])

    order = next(
        i for i, row in enumerate(demo_of(templates).stream) if row["event_id"] == decision["external_row_id"]
    )
    line = 2 + sum(len(t.stream) for t in templates[: templates.index(demo_of(templates))]) + order
    assert calls["GOOGLESHEETS_VALUES_UPDATE"]["arguments"] == {
        "spreadsheet_id": "sheet123",
        "range": f"A{line}:G{line}",
        "values": [shown["order_sheet"]["body"].split(" | ")],
        "value_input_option": "RAW",
        "auto_expand_sheet": True,
    }
    assert calls["GITHUB_CREATE_AN_ISSUE"]["arguments"] == {
        "owner": "demo-owner",
        "repo": "demo-repo",
        "title": shown["todo_list"]["title"],
        "body": shown["todo_list"]["body"],
    }
    event = calls["GOOGLECALENDAR_CREATE_EVENT"]["arguments"]
    start = datetime.fromisoformat(event.pop("start_datetime"))
    assert timedelta(hours=22) < start - datetime.now(UTC).replace(tzinfo=None) <= timedelta(days=1)
    assert event == {
        "calendar_id": "cal@group.test",
        "summary": shown["calendar"]["title"],
        "description": shown["calendar"]["body"],
        "timezone": "UTC",
        "event_duration_minutes": 30,
        "send_updates": "none",
        "create_meeting_room": False,
        "exclude_organizer": True,
    }
    assert calls["SLACK_SEND_MESSAGE"]["arguments"] == {
        "channel": "C123",
        "markdown_text": f"{shown['chat']['title']}\n{shown['chat']['body']}",
    }
    assert "_" not in shown["order_sheet"]["body"].split(" | ")[2]
    urls = {app: (await deliveries(api_apps, app))[0]["external_url"] for app in APPS}
    assert urls == {
        "order_sheet": f"https://docs.google.com/spreadsheets/d/sheet123/edit#gid=0&range=A{line}",
        "todo_list": "https://github.com/demo-owner/demo-repo/issues",
        "calendar": None,
        "chat": None,
    }


async def test_a_tool_outside_the_list_cannot_be_called(api_apps: Api, fake: FakeComposio) -> None:
    with pytest.raises(KeyError):
        await outside.execute("mail", "ca_1", {})
    assert not fake.calls


async def test_two_approvals_and_a_second_click_make_one_request_per_app(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps)
    path = f"{V1}/decisions/{(await waiting(api_apps, templates))[0]['id']}/approve"
    await asyncio.gather(api_apps.client.post(path, json={}), api_apps.client.post(path, json={}))
    await api_apps.client.post(path, json={})
    await api_apps.app.state.heartbeat.beat(datetime.now(UTC))
    await sent(api_apps)
    assert len(fake.calls) == 4


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(200, json={"successful": False, "error": "not_in_channel"}),
        httpx.Response(408),
        httpx.Response(409),
        httpx.Response(413),
        httpx.Response(500),
        httpx.Response(200, text="<html>"),
        httpx.ReadTimeout("slow"),
    ],
    ids=["app-error", "408", "409", "413", "500", "not-json", "timeout"],
)
async def test_an_unclear_answer_is_never_sent_again_by_itself(
    settings: Settings, gpu: GpuClient, templates: list[SeedTemplate], reply: Any
) -> None:
    fake = FakeComposio(reply=reply)
    async with connected(settings, gpu, fake) as api:
        await switch_on(api, "chat")
        await approve(api, (await waiting(api, templates))[0])
        await sent(api)
        [delivery] = await deliveries(api, "chat")
        app_error = (
            isinstance(reply, httpx.Response) and reply.status_code == 200 and b"succ" in reply.content
        )
        assert delivery["status"] == "unsure"
        assert delivery["last_error"] == (
            "The app answered with an error. Look there before sending it again."
            if app_error
            else "No clear answer, so it may have arrived."
        )
        assert (await apps(api))["chat"]["detail"] == "The last message did not clearly arrive."
        await api.app.state.sender.beat(datetime.now(UTC) + timedelta(days=1))
        await sent(api)
        assert len(fake.calls) == 1
        await api.client.post(f"{V1}/deliveries/{delivery['id']}/retry")
        await sent(api)
        assert len(fake.calls) == 2


@pytest.mark.parametrize(
    ("reply", "error"),
    [
        (httpx.ConnectError("refused"), "Refused: Composio could not be reached."),
        (httpx.Response(429), "Refused: The app refused the message (429)."),
    ],
    ids=["no-connection", "429"],
)
async def test_a_refused_message_is_tried_again_and_every_try_counts(
    settings: Settings, gpu: GpuClient, templates: list[SeedTemplate], reply: Any, error: str
) -> None:
    fake = FakeComposio(reply=reply)
    async with connected(settings, gpu, fake) as api:
        waits = no_waiting(api)
        await switch_on(api, "chat")
        await approve(api, (await waiting(api, templates))[0])
        await sent(api)
        [delivery] = await deliveries(api, "chat")
        assert (delivery["status"], delivery["last_error"], waits) == ("failed", error, [1, 4, 16])
        assert len(fake.calls) == 4 and await tries(api, "chat") == 4


async def not_sent(api: Api, app: str = "chat") -> str:
    delivery = (await deliveries(api, app))[0]
    assert delivery["status"] == "not_sent", delivery
    return delivery["last_error"]


NOT_OURS = "Not sent: this order did not come from the demo's own data."


async def test_nothing_a_visitor_typed_leaves(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    rows = demo_of(templates).stream[:40]
    # A demo scores only its own stored rows: an id of the visitor's own is refused, a changed value unused.
    own = [rows[0] | {"event_id": "own-1"}]
    assert (await api_apps.client.post(f"{BASE}/score", json={"rows": own})).status_code == 422
    changed = [row | {"cart_total_usd": row["cart_total_usd"] + 1} for row in rows]
    decision = next(d for d in await score(api_apps, changed) if d["execution_status"] != "no_action")
    assert decision["value_at_risk_usd"] in [row["cart_total_usd"] for row in rows]

    # A typed price, put back before the approval, and a typed number as a new value.
    levers = (await api_apps.client.get(BASE)).json()["controllable_levers"]
    priced = json.loads(json.dumps(levers))
    for lever in priced:
        for option in lever["options"]:
            option["direct_cost_usd"] += 1.234
    valued = json.loads(json.dumps(levers))
    for lever in valued:
        for option in lever["options"]:
            if isinstance(option["value"], int | float) and not isinstance(option["value"], bool):
                option["value"] = 4155550123
    for typed in (priced, valued):
        put = await api_apps.client.put(f"{BASE}/policy", json={"controllable_levers": typed})
        assert put.status_code == 200, put.text
        decisions = await waiting(api_apps, templates)
        await api_apps.client.put(f"{BASE}/policy", json={"controllable_levers": levers})
        if typed is valued:
            decisions = [d for d in decisions if 4155550123 in d["recommended_action"]["changes"].values()]
        await approve(api_apps, decisions[0])
        await sent(api_apps)
        assert await not_sent(api_apps) == NOT_OURS
    assert not fake.calls
    assert "delivery_not_sent" in (await api_apps.client.get(f"{V1}/activity")).text

    # An order stored before demos scored only their own rows may still hold typed words, or a typed id.
    for typed in ({"masked_payload": rows[0] | {"note": "typed"}}, {"external_row_id": "typed-1"}):
        decisions = await waiting(api_apps, templates)
        async with api_apps.app.state.sessions() as session:
            await session.execute(
                update(StreamDecision).where(StreamDecision.id == UUID(decisions[0]["id"])).values(**typed)
            )
            await session.commit()
        await approve(api_apps, decisions[0])
        await sent(api_apps)
        assert await not_sent(api_apps) == NOT_OURS
    assert not fake.calls


async def test_a_business_of_a_visitor_or_a_team_sends_nothing(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    owner = browser(api_apps)
    await sign_up(owner, "owner@shop.test")
    slug = await add_business(owner, templates, "corner_shop")
    listed = (await owner.get(f"{V1}/workspaces/{slug}/apps")).json()
    chat = next(a for a in listed if a["app"] == "chat")
    assert chat["state"] == "needs_key" and chat["detail"].startswith("Only the demo businesses send here.")
    await owner.put(f"{V1}/workspaces/{slug}/apps/chat", json={"is_on": True})
    scored = await owner.post(f"{V1}/workspaces/{slug}/score", json={"rows": demo_of(templates).stream[:40]})
    decision = next(d for d in scored.json()["decisions"] if d["execution_status"] == "awaiting_approval")
    await owner.post(f"{V1}/decisions/{decision['id']}/approve", json={})
    found = (await owner.get(f"{V1}/workspaces/{slug}/deliveries")).json()
    assert {d["status"] for d in found if d["app"] == "chat"} == {"not_connected"}
    await sent(api_apps)
    assert not fake.calls


@given(
    typed=st.text(min_size=12, max_size=60).map(lambda text: f"typed:{text}"),
)
@hypothesis_settings(
    max_examples=8, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture]
)
def test_no_text_put_in_a_row_reaches_a_request(
    tmp_path: Path, templates: list[SeedTemplate], typed: str
) -> None:
    async def run() -> None:
        from adapters.fallback_engine import CalibratedHybridFallbackEngine
        from checkpoint_store import CheckpointStore, MemoryObjects
        from worker import Worker

        settings = Settings(
            _env_file=None,
            database_url=f"sqlite+aiosqlite:///{tmp_path / f'{uuid.uuid4().hex}.db'}",
            heartbeat_s=0,
        )
        worker = Worker(CalibratedHybridFallbackEngine(), CheckpointStore(MemoryObjects()))
        fake = FakeComposio()
        gpu = GpuClient([tier("primary", worker)], score_timeout_s=3.0)
        async with connected(settings, gpu, fake) as api:
            await switch_on(api)
            template = demo_of(templates)
            free = template.free_text_column
            rows = [row | {free: typed} for row in template.stream[:40]]
            held = [d for d in await score(api, rows) if d["execution_status"] == "awaiting_approval"]
            assert held
            for decision in held:
                await approve(api, decision)
            await sent(api)
            said = b"".join(r.content + str(r.url).encode() for r in fake.requests).decode()
            assert typed not in said and json.dumps(typed)[1:-1] not in said

    asyncio.run(run())


async def test_the_limits_stop_at_20_in_an_hour_and_75_in_a_day(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    orders = await waiting(api_apps, templates)
    await earlier_tries(api_apps, "chat", 19, timedelta(minutes=30))

    async def why(order: dict[str, Any]) -> str | None:
        shown = (await api_apps.client.get(f"{V1}/decisions/{order['id']}/messages")).json()
        return next(m for m in shown if m["app"] == "chat")["why"]

    assert await why(orders[0]) is None
    await approve(api_apps, orders[0])
    await sent(api_apps)
    assert await why(orders[1]) == "Not sent: the limit of 20 tries an hour for this app is reached."
    await approve(api_apps, orders[1])
    await sent(api_apps)
    assert await not_sent(api_apps) == "Not sent: the limit of 20 tries an hour for this app is reached."
    assert len(fake.calls) == 1

    # Each app has its own count.
    await switch_on(api_apps, "calendar")
    await approve(api_apps, orders[2])
    await sent(api_apps)
    assert (await deliveries(api_apps, "calendar"))[0]["status"] == "sent"
    assert (await api_apps.client.put(f"{BASE}/apps/calendar", json={"is_on": False})).status_code == 200

    # The count is not in the deliveries, so putting the demo back keeps it.
    assert (await api_apps.client.post(f"{BASE}/stream/control", json={"action": "reset"})).status_code == 200
    assert (await api_apps.client.post(f"{BASE}/restore")).status_code == 200
    await switch_on(api_apps, "chat")
    await approve(api_apps, (await waiting(api_apps, templates))[0])
    await sent(api_apps)
    assert "20 tries an hour" in await not_sent(api_apps)

    await earlier_tries(api_apps, "chat", 55, timedelta(hours=5))
    later = Sender(api_apps.app.state.sessions, clock=lambda: datetime.now(UTC) + timedelta(hours=2))
    [delivery] = await deliveries(api_apps, "chat")
    api_apps.app.state.sender = later
    await api_apps.client.post(f"{V1}/deliveries/{delivery['id']}/retry")
    await sent(api_apps)
    assert await not_sent(api_apps) == "Not sent: the limit of 75 tries a day for this app is reached."


async def test_what_starts_by_itself_uses_half_and_a_person_still_can(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    await earlier_tries(api_apps, "chat", 9, timedelta(minutes=30))
    assert (await api_apps.client.post(f"{BASE}/automations", json=RULE)).status_code == 201
    started = [
        d
        for d in await score(api_apps, demo_of(templates).stream[:40])
        if d["execution_status"] == "auto_executed"
    ]
    assert len(started) > 1
    await sent(api_apps)
    statuses = [d["status"] for d in await deliveries(api_apps, "chat")]
    assert statuses.count("sent") == 1 and statuses.count("not_sent") == len(started) - 1
    held = next(d for d in await deliveries(api_apps, "chat") if d["status"] == "not_sent")
    assert held["last_error"] == "Not sent: the limit of 10 tries an hour for this app is reached."

    # A person's "send it again", on a message that started by itself.
    await api_apps.client.post(f"{V1}/deliveries/{held['id']}/retry")
    await sent(api_apps)
    assert len(fake.calls) == 2


async def test_the_waiting_list_finishing_alone_counts_as_by_itself(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    orders = await waiting(api_apps, templates)
    await earlier_tries(api_apps, "chat", 10, timedelta(minutes=30))
    run = await api_apps.client.post(f"{BASE}/workflows/clear_queue/run", json={"finish_alone": True})
    assert run.status_code < 300, run.text
    await asyncio.gather(*api_apps.app.state.workflows.tasks.values())
    await sent(api_apps)
    assert "10 tries an hour" in await not_sent(api_apps)
    assert not fake.calls
    # A person's click still goes, for an order the run left waiting.
    for order in orders:
        current = (await api_apps.client.get(f"{V1}/decisions/{order['id']}")).json()
        if current["execution_status"] == "awaiting_approval":
            await approve(api_apps, current)
            await sent(api_apps)
            break
    assert len(fake.calls) == 1


async def test_a_silent_composio_holds_nothing_up(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps)
    order = (await waiting(api_apps, templates))[0]
    fake.gate = asyncio.Event()
    streams = api_apps.app.state.streams
    try:
        async with asyncio.timeout(20):
            await approve(api_apps, order)
            await api_apps.client.post(f"{BASE}/automations", json=RULE)
            await score(api_apps, demo_of(templates).stream[:40])
            queued = len(await deliveries(api_apps, "chat"))
            while len(await deliveries(api_apps, "chat")) == queued:
                assert await streams.step(DEMO)
            position = streams.stream(DEMO).position
            assert await streams.step(DEMO)
            assert streams.stream(DEMO).position == position + 1
            await api_apps.app.state.heartbeat.beat(datetime.now(UTC))
    finally:
        fake.gate.set()


async def test_outside_sends_go_one_at_a_time_and_each_is_timed_under_its_order(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    orders = (await waiting(api_apps, templates))[:3]
    fake.gate = asyncio.Event()
    try:
        for order in orders:
            await approve(api_apps, order)
        for _ in range(500):
            if fake.calls:
                break
            await asyncio.sleep(0.01)
        await asyncio.sleep(0.15)
        assert len(fake.calls) == 1
        statuses = sorted(d["status"] for d in await deliveries(api_apps, "chat"))
        assert statuses == ["unsure", "waiting", "waiting"]
    finally:
        fake.gate.set()
    await sent(api_apps)
    await recorder.flush()
    async with api_apps.app.state.sessions() as session:
        # A run of its own; the step of the same name inside `check_order` has a parent.
        runs = list(
            await session.scalars(select(Span).where(Span.name == "send_to_app", Span.parent_id.is_(None)))
        )
        business = await session.scalar(select(Workspace.id).where(Workspace.slug == DEMO))
    assert {str(run.decision_id) for run in runs} == {order["id"] for order in orders}
    assert {run.workspace_id for run in runs} == {business}


async def test_stop_holds_a_message_and_a_switch_off_drops_it(
    settings: Settings, gpu: GpuClient, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    fake.gate = asyncio.Event()
    async with connected(settings, gpu, fake, wait=False) as api:
        await switch_on(api, "chat", "calendar")
        await approve(api, (await waiting(api, templates))[0])
        await api.client.put(f"{BASE}/stop", json={"is_stopped": True})
        await api.client.put(f"{BASE}/apps/calendar", json={"is_on": False})
        fake.gate.set()
        await sent(api)
        assert (await deliveries(api, "chat"))[0]["status"] == "waiting" and not fake.calls
        await api.client.put(f"{BASE}/stop", json={"is_stopped": False})
        await sent(api)
        assert (await deliveries(api, "chat"))[0]["status"] == "sent"
        [calendar] = await deliveries(api, "calendar")
        assert calendar["status"] == "failed" and "switched off" in calendar["last_error"]
        assert len(fake.calls) == 1


def test_every_seeded_order_has_its_own_line_and_a_demo_shaped_id(templates: list[SeedTemplate]) -> None:
    import re

    from app.services.activity import DEMO_ORDER_ID

    async def lines() -> list[int]:
        outside.start(Settings(_env_file=None), templates)
        return [
            outside.first_line[template.slug] + position
            for template in templates
            for position in range(len(template.stream))
        ]

    taken = asyncio.run(lines())
    assert len(set(taken)) == len(taken) and min(taken) == 2
    ids = [str(row[t.id_column]) for t in templates for row in t.stream]
    assert all(re.fullmatch(DEMO_ORDER_ID, order) for order in ids) and len(ids) > 1000


async def test_by_itself_stops_at_37_a_day_and_goes_again_when_the_hour_is_over(
    api_apps: Api, fake: FakeComposio, templates: list[SeedTemplate]
) -> None:
    await switch_on(api_apps, "chat")
    assert (await api_apps.client.post(f"{BASE}/automations", json=RULE)).status_code == 201
    rows = demo_of(templates).stream[:40]
    await earlier_tries(api_apps, "chat", 37, timedelta(hours=5))
    await score(api_apps, rows)
    await sent(api_apps)
    assert await not_sent(api_apps) == "Not sent: the limit of 37 tries a day for this app is reached."
    assert not fake.calls

    # A day later the old tries no longer count; then the hour fills and empties again.
    later = datetime.now(UTC) + timedelta(days=1)
    api_apps.app.state.sender.clock = lambda: later
    await score(api_apps, rows)
    await sent(api_apps)
    assert len(fake.calls) == 10
    api_apps.app.state.sender.clock = lambda: later + timedelta(minutes=61)
    await score(api_apps, rows)
    await sent(api_apps)
    assert len(fake.calls) > 10
