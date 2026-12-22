"""Who may see and change what: the walk over every route, roles, ownership and the cross-site check."""

import asyncio
import re
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi.routing import APIRoute
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import func, select

from app.models.entities import Activity, Base, Team, User, WebFind, Workspace
from app.routes import workspaces as workspace_routes
from app.schemas.seed import SeedTemplate
from app.services.access import Viewer, can_see
from conftest import Api

V1 = "/api/v1"
FINTECH = "fintech_checkout"
PASSWORD = "a-long-enough-password"


def browser(api: Api, base: str = "http://api", **headers: str) -> httpx.AsyncClient:
    """Another visitor: its own cookies, the same running app."""
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=api.app), base_url=base, headers=headers)


async def sign_up(client: httpx.AsyncClient, email: str) -> dict[str, Any]:
    body = {"email": email, "password": PASSWORD, "name": "Ada", "team_name": "Corner shop"}
    reply = await client.post(f"{V1}/auth/sign-up", json=body)
    assert reply.status_code == 200, reply.text
    return reply.json()


async def member(api: Api, admin: httpx.AsyncClient, role: str) -> httpx.AsyncClient:
    token = (await admin.post(f"{V1}/team/invites", json={"role": role})).json()["token"]
    client = browser(api)
    body = {"email": f"{role}@shop.test", "password": PASSWORD, "name": role.title(), "token": token}
    assert (await client.post(f"{V1}/auth/join", json=body)).status_code == 200
    return client


def fintech(templates: list[SeedTemplate]) -> SeedTemplate:
    return next(template for template in templates if template.slug == FINTECH)


def business(templates: list[SeedTemplate], slug: str) -> dict[str, Any]:
    source = fintech(templates)
    return {
        "slug": slug,
        "name": "Corner shop",
        "target_column": source.target_column,
        "value_at_risk_column": source.value_at_risk_column,
        "natural_language_policy": source.natural_language_policy,
        "class_descriptions": source.class_descriptions,
        "safe_classes": source.safe_classes,
        "rows": source.anchors,
        "controllable_levers": [lever.model_dump() for lever in source.controllable_levers],
    }


async def add_business(client: httpx.AsyncClient, templates: list[SeedTemplate], slug: str) -> str:
    reply = await client.post(f"{V1}/workspaces", json=business(templates, slug))
    assert reply.status_code == 201, reply.text
    assert reply.json()["workspace"]["is_yours"]
    return reply.json()["workspace"]["slug"]


def every_route(routes: list, prefix: str = "") -> Iterator[tuple[str, str]]:
    for route in routes:
        if isinstance(route, APIRoute):
            yield from ((method, prefix + route.path) for method in route.methods)
        elif hasattr(route, "original_router"):
            yield from every_route(route.original_router.routes, prefix + route.include_context.prefix)


# Path parameters that name something private: the walk fills each with another visitor's value.
PRIVATE = (
    "run_id",
    "model_id",
    "version_id",
    "slug",
    "anchor_id",
    "decision_id",
    "session_id",
    "member_id",
    "invite_id",
    "trace_id",
    "automation_id",
    "delivery_id",
    "app",
    "screen_id",
    "find_id",
    "own_id",
    "example_id",
    "own_model_id",
    "ai_slug",
)
# Not private: an invite's token is the permission to read it, and a query tool is the same for everyone.
OPEN = ("token", "tool", "kind", "owner", "name")
# Takes a slug but looks nothing up: it names a business that does not exist yet and stores nothing.
NO_LOOKUP = {("POST", f"{V1}/workspaces/{{slug}}/ingest")}


async def test_a_second_visitor_finds_nothing_private(api: Api, templates: list[SeedTemplate]) -> None:
    owner = browser(api)
    await sign_up(owner, "owner@shop.test")
    slug = await add_business(owner, templates, "corner_shop")
    detail = (await owner.get(f"{V1}/workspaces/{slug}")).json()
    row = fintech(templates).stream[0]
    scored = await owner.post(f"{V1}/workspaces/{slug}/score", json={"rows": [row]})
    invite = await owner.post(f"{V1}/team/invites", json={"role": "viewer"})
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "ask_person"}
    added = await owner.post(f"{V1}/workspaces/{slug}/automations", json=rule)
    some = await owner.post(f"{V1}/workspaces/{slug}/score", json={"rows": fintech(templates).stream[:40]})
    waiting = next(d for d in some.json()["decisions"] if d["execution_status"] == "awaiting_approval")
    assert (await owner.post(f"{V1}/decisions/{waiting['id']}/approve", json={})).status_code == 200
    sent = (await owner.get(f"{V1}/workspaces/{slug}/deliveries")).json()
    run = await owner.post(f"{V1}/workspaces/{slug}/workflows/improve_models/run", json={"job": "problem"})
    await asyncio.gather(*api.app.state.workflows.tasks.values())
    boards = (await owner.get(f"{V1}/workspaces/{slug}/models")).json()["boards"]
    screen = {"title": "Mine", "question": "", "source": "built", "program": "root = Screen([])"}
    saved = await owner.post(f"{V1}/workspaces/{slug}/screens", json=screen)
    # A find that fits the business, so that only the owner check can turn a stranger away.
    async with api.app.state.sessions() as session:
        mine = await session.scalar(select(Workspace).where(Workspace.slug == slug))
        mine.industry_template = FINTECH
        find = WebFind(
            industry=FINTECH,
            problem="gift_card_triangulation",
            url="https://ftc.gov/x",
            site="ftc.gov",
            title="A title",
            quote="A quote.",
        )
        session.add(find)
        await session.commit()
    sorts = {"name": "Sorter", "kind": "sort", "goal": "Sort a message by topic.", "answers": ["a", "b"]}
    own = (await owner.post(f"{V1}/workspaces/{slug}/own-ai", json=sorts)).json()
    pairs = [
        {"question": f"message number {n} about {'ab'[n % 2] * 6}", "answer": "ab"[n % 2]} for n in range(20)
    ]
    example = (await owner.post(f"{V1}/own-ai/{own['id']}/examples", json={"rows": pairs})).json()["rows"][0]
    choices = {"ways": ["simple"], "approved_limit_usd": 0}
    assert (await owner.post(f"{V1}/own-ai/{own['id']}/train", json=choices)).status_code == 202
    await asyncio.gather(*api.app.state.workflows.tasks.values())
    attempt = (await owner.get(f"{V1}/own-ai/{own['id']}")).json()["models"][0]
    values = {
        "screen_id": saved.json()["id"],
        "own_id": own["id"],
        "example_id": example["id"],
        "own_model_id": attempt["id"],
        # Not opened to users, so the three open addresses answer 404 as well.
        "ai_slug": own["slug"],
        "run_id": run.json()["id"],
        "model_id": boards[0]["models"][0]["id"],
        "version_id": (await owner.get(f"{V1}/workspaces/{slug}/data")).json()["versions"][0]["id"],
        "automation_id": added.json()["id"],
        "delivery_id": sent[0]["id"],
        "app": "practice_orders",
        "find_id": str(find.id),
        "slug": slug,
        "anchor_id": detail["anchors"][0]["id"],
        "decision_id": scored.json()["decisions"][0]["id"],
        "session_id": (await owner.get(f"{V1}/me/sessions")).json()[0]["id"],
        "member_id": (await owner.get(f"{V1}/team")).json()["members"][0]["id"],
        "invite_id": invite.json()["id"],
        "trace_id": (await owner.get(f"{V1}/observability", params={"workspace": slug})).json()["slowest"][0][
            "trace_id"
        ],
    }
    assert set(values) == set(PRIVATE)
    assert (await owner.get(f"{V1}/runs/{values['trace_id']}")).status_code == 200
    # A body that passes validation, so that the answer is about access and not about the body.
    bodies = {
        "PATCH /workspaces/{slug}/anchors/{anchor_id}": {"is_enabled": False},
        "PUT /workspaces/{slug}/policy": {"risk_threshold": 0.5},
        "POST /workspaces/{slug}/score": {"rows": [row]},
        "POST /workspaces/{slug}/what-if": {"row": row},
        "POST /workspaces/{slug}/why": {"row": row},
        "POST /workspaces/{slug}/stream/control": {"action": "reset"},
        "POST /workspaces/{slug}/arena/run": {},
        "POST /decisions/{decision_id}/approve": {},
        "POST /decisions/{decision_id}/feedback": {"corrected_label": "x", "rationale": "y"},
        "PATCH /team/members/{member_id}": {"role": "viewer"},
        "POST /workspaces/{slug}/automations": rule,
        "POST /workspaces/{slug}/automations/try": rule,
        "PUT /workspaces/{slug}/automations/order": {"ids": []},
        "PATCH /automations/{automation_id}": {"is_enabled": False},
        "PUT /workspaces/{slug}/stop": {"is_stopped": True},
        "PUT /workspaces/{slug}/apps/{app}": {"is_on": False},
        "POST /workspaces/{slug}/models/live": {"job": "problem", "target": "x", "model_id": None},
        "POST /models/{model_id}/predict": {"row": row},
        "POST /workspaces/{slug}/fix-plan": {"budget_usd": 1},
        "PUT /workspaces/{slug}/workflows/{kind}": {"is_on": False, "settings": {}},
        "POST /workspaces/{slug}/workflows/{kind}/run": {},
        "POST /workflow-runs/{run_id}/answer": {"go": False},
        "POST /workspaces/{slug}/screens": screen,
        "POST /workspaces/{slug}/screens/write": {"question": "What costs most?"},
    }
    ask = {"question": "x"}
    bodies |= {
        "POST /workspaces/{slug}/own-ai": sorts,
        "POST /own-ai/{own_id}/examples": {"rows": pairs[:1]},
        "POST /own-ai/{own_id}/gather": {"source": "orders"},
        "PATCH /own-examples/{example_id}": {"state": "removed"},
        "POST /own-ai/{own_id}/estimate": {"ways": ["simple"]},
        "POST /own-ai/{own_id}/train": choices,
        "POST /own-ai/{own_id}/live": {"model_id": attempt["id"]},
        "POST /own-models/{own_model_id}/claim": {"text": "97"},
        "POST /own-ai/{ai_slug}/ask": ask,
        "POST /own-ai/{ai_slug}/thumbs": {"is_good": True, "answer": "a", **ask},
    }
    queries = {"GET /own-ai/{own_id}/exam": {"model_id": attempt["id"]}}
    # An admin passes every role check, so for them too only the owner check stands in the way.
    other_admin = browser(api)
    await sign_up(other_admin, "other@shop.test")
    walked = set()
    for method, path in every_route(api.app.routes):
        names = re.findall(r"{(\w+)}", path)
        unknown = set(names) - set(PRIVATE) - set(OPEN)
        assert not unknown, f"{path}: add {unknown} to PRIVATE (and its value) or to OPEN in this test"
        if not set(names) & set(PRIVATE) or (method, path) in NO_LOOKUP:
            continue
        body = bodies.get(f"{method} {path.removeprefix(V1)}")
        query = queries.get(f"{method} {path.removeprefix(V1)}")
        for client in (browser(api), other_admin):
            async with asyncio.timeout(5):
                reply = await client.request(
                    method, path.format(**values, tool="totals", kind="clear_queue"), json=body, params=query
                )
            assert reply.status_code == 404, f"{method} {path}: {reply.status_code} {reply.text}"
        walked.add(path)
    assert f"{V1}/workspaces/{{slug}}/stream" in walked and f"{V1}/team/members/{{member_id}}" in walked
    assert {f"{V1}/decisions/{{decision_id}}", f"{V1}/workspaces/{{slug}}/decisions"} <= walked
    for path in ("activity", "activity.csv", "observability"):
        assert (await other_admin.get(f"{V1}/{path}", params={"workspace": slug})).status_code == 404


async def test_the_record_shows_a_visitor_only_what_is_theirs(
    api: Api, templates: list[SeedTemplate]
) -> None:
    owner = browser(api)
    await sign_up(owner, "owner@shop.test")
    slug = await add_business(owner, templates, "corner_shop")
    stranger = browser(api)
    unknown = {"email": "nobody@shop.test", "password": "not the password"}
    assert (await stranger.post(f"{V1}/auth/sign-in", json=unknown)).status_code == 401

    mine = (await owner.get(f"{V1}/activity")).json()["items"]
    assert [line["kind"] for line in mine if line["workspace_slug"] == slug] == ["business_added"]
    assert "signed_up" in [line["kind"] for line in mine]
    for client in (stranger, owner):
        everything = (await client.get(f"{V1}/activity")).json()["items"]
        assert "sign_in_failed" not in [line["kind"] for line in everything], "it names no account of theirs"
    theirs = (await stranger.get(f"{V1}/activity")).json()["items"]
    assert not {"signed_up", "business_added"} & {line["kind"] for line in theirs}
    assert (await stranger.get(f"{V1}/notifications")).json()["unread"] == 0
    assert (await owner.get(f"{V1}/workspaces/{slug}")).status_code == 200


async def test_every_public_demo_can_be_used_with_no_cookie(api: Api, templates: list[SeedTemplate]) -> None:
    listed = (await browser(api).get(f"{V1}/workspaces")).json()
    assert {entry["slug"] for entry in listed} == {template.slug for template in templates}
    assert not any(entry["is_yours"] for entry in listed)
    for source in templates:
        path = f"{V1}/workspaces/{source.slug}"
        assert (await browser(api).get(path)).status_code == 200
        scored = await browser(api).post(f"{path}/score", json={"rows": source.stream[:40]})
        assert scored.status_code == 200, scored.text
        waiting = [d for d in scored.json()["decisions"] if d["execution_status"] == "awaiting_approval"]
        approved = await browser(api).post(f"{V1}/decisions/{waiting[0]['id']}/approve", json={})
        assert approved.status_code == 200, approved.text
        corrected = await browser(api).post(
            f"{V1}/decisions/{waiting[0]['id']}/feedback",
            json={"corrected_label": source.safe_classes[0], "rationale": "Known customer"},
        )
        assert corrected.status_code == 200, corrected.text
        changed = await browser(api).put(f"{path}/policy", json={"risk_threshold": 0.5})
        assert changed.status_code == 200, changed.text
        for action in ("inject_anomaly_burst", "start", "pause"):
            control = await browser(api).post(f"{path}/stream/control", json={"action": action})
            assert control.status_code == 200, control.text
        refused = await browser(api).delete(path)
        assert refused.status_code == 403 and "demo" in refused.json()["detail"]


async def test_each_role_is_refused_what_it_may_not_do(api: Api, templates: list[SeedTemplate]) -> None:
    admin = browser(api)
    await sign_up(admin, "admin@shop.test")
    slug = await add_business(admin, templates, "corner_shop")
    source = fintech(templates)
    path = f"{V1}/workspaces/{slug}"
    detail = (await admin.get(path)).json()
    scored = await admin.post(f"{path}/score", json={"rows": source.stream[:40]})
    decisions = scored.json()["decisions"]
    decision = next(d for d in decisions if d["execution_status"] == "awaiting_approval")["id"]
    viewer = await member(api, admin, "viewer")
    approver = await member(api, admin, "approver")
    invite = (await admin.post(f"{V1}/team/invites", json={"role": "viewer"})).json()["id"]
    myself = (await viewer.get(f"{V1}/me")).json()["user"]["id"]
    run = (await admin.post(f"{path}/workflows/clear_queue/run", json={})).json()["id"]
    await asyncio.gather(*api.app.state.workflows.tasks.values())
    live = {"job": "problem", "target": "x", "model_id": None}
    screen = {"title": "Mine", "question": "", "source": "built", "program": "root = Screen([])"}
    kept = (await admin.post(f"{path}/screens", json=screen)).json()["id"]
    changes = {
        "approver": [
            ("POST", f"{V1}/decisions/{decision}/approve", {}),
            (
                "POST",
                f"{V1}/decisions/{decision}/feedback",
                {"corrected_label": source.safe_classes[0], "rationale": "Known"},
            ),
            ("POST", f"{path}/fix-plan", {"budget_usd": 1}),
            ("POST", f"{path}/workflows/clear_queue/run", {}),
            ("POST", f"{V1}/workflow-runs/{run}/answer", {"go": False}),
        ],
        "admin": [
            ("POST", f"{path}/models/live", live),
            ("PUT", f"{path}/workflows/clear_queue", {"is_on": False, "settings": {}}),
            ("POST", f"{path}/workflows/improve_models/run", {}),
            ("POST", f"{path}/workflows/health_round/run", {}),
            ("PUT", f"{path}/policy", {"risk_threshold": 0.5}),
            ("PATCH", f"{path}/anchors/{detail['anchors'][0]['id']}", {"is_enabled": False}),
            ("POST", f"{path}/stream/control", {"action": "pause"}),
            ("POST", f"{path}/score", {"rows": source.stream[:1]}),
            ("POST", f"{V1}/workspaces", business(templates, "second_shop")),
            ("POST", f"{path}/ingest", None),
            ("DELETE", path, None),
            ("POST", f"{V1}/team/invites", {"role": "viewer"}),
            ("PATCH", f"{V1}/team", {"name": "Mine now"}),
            ("PATCH", f"{V1}/team/members/{myself}", {"role": "admin"}),
            ("DELETE", f"{V1}/team/invites/{invite}", None),
            ("POST", f"{path}/screens", screen),
            ("DELETE", f"{V1}/screens/{kept}", None),
        ],
    }
    for role, routes in changes.items():
        for method, url, body in routes:
            reply = await viewer.request(method, url, json=body)
            assert reply.status_code == 403, f"{method} {url}: {reply.text}"
            assert f"needs the {role} role" in reply.json()["detail"]
    for method, url, body in changes["admin"]:
        assert (await approver.request(method, url, json=body)).status_code == 403
    assert (await viewer.get(path)).status_code == 200
    assert (await approver.post(f"{V1}/decisions/{decision}/approve", json={})).status_code == 200


async def test_a_hidden_slug_is_not_revealed_and_a_visible_one_conflicts(
    api: Api, templates: list[SeedTemplate]
) -> None:
    first, second = browser(api), browser(api)
    await add_business(first, templates, "corner_shop")
    again = await first.post(f"{V1}/workspaces", json=business(templates, "corner_shop"))
    assert again.status_code == 409
    other = await add_business(second, templates, "corner_shop")
    assert re.fullmatch(r"corner_shop_[0-9a-f]{6}", other)
    assert (await second.get(f"{V1}/workspaces/corner_shop")).status_code == 404
    demo = await second.post(f"{V1}/workspaces", json=business(templates, FINTECH))
    assert demo.status_code == 409


async def test_removing_a_business_leaves_no_row_of_it(api: Api, templates: list[SeedTemplate]) -> None:
    owner = browser(api)
    source = fintech(templates)
    # More rows than the examples and checking rows take, so that there is something to replay.
    config = business(templates, "corner_shop") | {"rows": source.anchors + source.stream[:100]}
    created = await owner.post(f"{V1}/workspaces", json=config)
    assert created.json()["stream_rows"] > 0 and "rz_guest" in owner.cookies
    slug = "corner_shop"
    path = f"{V1}/workspaces/{slug}"
    await owner.post(f"{path}/score", json={"rows": source.stream[:3]})
    await owner.post(f"{path}/stream/control", json={"action": "start"})
    async with api.app.state.sessions() as session:
        removed_id = await session.scalar(select(Workspace.id).where(Workspace.slug == slug))

    assert (await owner.delete(path)).status_code == 204

    assert (await owner.get(path)).status_code == 404
    assert slug not in api.app.state.streams.streams
    async with api.app.state.sessions() as session:
        for table in Base.metadata.sorted_tables:
            if "workspace_id" in table.c:
                left = select(func.count()).select_from(table).where(table.c.workspace_id == removed_id)
                assert await session.scalar(left) == 0, table.name
        line = await session.scalar(select(Activity).where(Activity.kind == "business_removed"))
        assert line.workspace_id is None and line.details == {}

    # What a request that overlapped the removal leaves behind.
    leftover = api.app.state.streams.stream(slug)
    leftover.position, leftover.restored = 5, True
    assert (await owner.post(f"{V1}/workspaces", json=config)).status_code == 201
    assert (await owner.get(path)).json()["stream"]["position"] == 0


async def test_only_adding_a_business_gives_a_guest_cookie(api: Api, templates: list[SeedTemplate]) -> None:
    client = browser(api)
    control = f"{V1}/workspaces/{FINTECH}/stream/control"
    assert (await client.post(control, json={"action": "pause"})).status_code == 200
    assert "rz_guest" not in client.cookies
    slug = await add_business(client, templates, "corner_shop")
    token = client.cookies["rz_guest"]
    assert (await client.post(control, json={"action": "pause"})).status_code == 200
    assert client.cookies["rz_guest"] == token
    assert (await client.get(f"{V1}/workspaces/{slug}")).status_code == 200


async def open_stream(api: Api, path: str, cookie: str, seen: list[bytes]) -> None:
    """Reads an event stream straight from the app, which httpx cannot do. Returns when the server ends it."""
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [(b"host", b"api"), (b"cookie", cookie.encode())],
        "client": ("127.0.0.1", 1),
        "server": ("api", 80),
    }
    asked = False

    async def receive() -> dict[str, Any]:
        nonlocal asked
        if not asked:
            asked = True
            return {"type": "http.request", "body": b"", "more_body": False}
        await asyncio.Event().wait()  # this browser never hangs up
        raise AssertionError

    async def send(message: dict[str, Any]) -> None:
        if message.get("body"):
            seen.append(message["body"])

    await api.app(scope, receive, send)


async def test_an_open_stream_ends_when_its_member_is_removed(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(workspace_routes, "STREAM_RECHECK_S", 0.05)
    admin = browser(api)
    await sign_up(admin, "admin@shop.test")
    slug = await add_business(admin, templates, "corner_shop")
    viewer = await member(api, admin, "viewer")
    gone = (await viewer.get(f"{V1}/me")).json()["user"]["id"]
    seen: list[bytes] = []
    cookie = f"rz_session={viewer.cookies['rz_session']}"
    watching = asyncio.create_task(open_stream(api, f"{V1}/workspaces/{slug}/stream", cookie, seen))
    await asyncio.sleep(0.15)
    assert seen and not watching.done()

    assert (await admin.delete(f"{V1}/team/members/{gone}")).status_code == 200
    await asyncio.wait_for(watching, 2)
    before = len(seen)
    row = fintech(templates).stream[0]
    await admin.post(f"{V1}/workspaces/{slug}/score", json={"rows": [row]})
    assert len(seen) == before


async def test_only_our_own_pages_may_change_things(api: Api) -> None:
    path = f"{V1}/auth/sign-out"
    foreign = await browser(api).post(path, headers={"origin": "https://elsewhere.example"})
    assert foreign.status_code == 403
    assert (await browser(api).post(path, headers={"origin": "null"})).status_code == 403
    proxied = {"origin": "https://shop.example", "x-forwarded-host": "shop.example"}
    assert (await browser(api).post(path, headers=proxied)).status_code == 200
    for allowed in ({"origin": "http://api"}, {"origin": "http://localhost:3000"}, {}):
        assert (await browser(api).post(path, headers=allowed)).status_code == 200, allowed
    reading = await browser(api).get(f"{V1}/me", headers={"origin": "https://elsewhere.example"})
    assert reading.status_code == 200


ids = st.sampled_from([None, 1, 2])
hashes = st.sampled_from([None, "a", "b"])


@given(
    owner_team=ids,
    owner_hash=hashes,
    team=st.sampled_from([1, 2]),
    guest_hash=hashes,
    is_member=st.booleans(),
)
def test_an_owned_business_is_seen_only_by_its_team_or_its_browser(
    owner_team: int | None, owner_hash: str | None, team: int | None, guest_hash: str | None, is_member: bool
) -> None:
    workspace = Workspace(owner_team_id=owner_team, owner_guest_hash=owner_hash)
    viewer = (
        Viewer("member", User(role="admin"), Team(id=team), guest_hash)
        if is_member
        else Viewer("guest", guest_hash=guest_hash)
    )
    holds_team = is_member and owner_team is not None and team == owner_team
    holds_hash = owner_hash is not None and guest_hash == owner_hash
    public = owner_team is None and owner_hash is None
    assert can_see(workspace, viewer) == (public or holds_team or holds_hash)
