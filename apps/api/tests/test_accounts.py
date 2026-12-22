"""Accounts, sessions, invites, teams and the demo team, through the running app."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from test_access import PASSWORD, V1, add_business, browser, member, sign_up

from app.models.entities import Activity, SignInSession, Team, User, Workspace
from app.schemas.seed import SeedTemplate
from app.services import accounts
from app.services.workspaces import NotFound
from conftest import Api

CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"


def later(**ago: float) -> datetime:
    return datetime.now(UTC) + timedelta(**ago)


async def signed_in(client, email: str, password: str = PASSWORD) -> int:
    body = {"email": email, "password": password}
    return (await client.post(f"{V1}/auth/sign-in", json=body)).status_code


async def kind(client) -> str:
    return (await client.get(f"{V1}/me")).json()["kind"]


async def test_signing_up_out_and_in(api: Api) -> None:
    client = browser(api, **{"user-agent": CHROME})
    me = await sign_up(client, "Ada@Shop.test")
    assert me["user"]["email"] == "ada@shop.test" and me["user"]["role"] == "admin"
    assert "manage_team" in me["can"]
    first = client.cookies["rz_session"]
    [session] = (await client.get(f"{V1}/me/sessions")).json()
    assert session["device"] == "Chrome on Mac" and session["is_current"]
    taken = await browser(api).post(
        f"{V1}/auth/sign-up",
        json={"email": "ada@shop.test", "password": PASSWORD, "name": "B", "team_name": "C"},
    )
    assert taken.status_code == 409 and "Sign in" in taken.json()["detail"]

    assert await signed_in(client, "ada@shop.test") == 200
    assert client.cookies["rz_session"] != first, "signing in rotates to a new session"
    assert len((await client.get(f"{V1}/me/sessions")).json()) == 1
    assert (await client.post(f"{V1}/auth/sign-out")).json()["kind"] == "guest"
    assert await kind(client) == "guest"

    async with api.app.state.sessions() as db:
        stored = await db.scalar(select(User))
        kinds = set(await db.scalars(select(Activity.kind)))
    assert stored.password_hash.startswith("scrypt$16384$8$1$") and PASSWORD not in stored.password_hash
    assert {"signed_up", "signed_in", "signed_out"} <= kinds


async def test_an_unknown_address_and_a_wrong_password_look_the_same(api: Api) -> None:
    await sign_up(browser(api), "ada@shop.test")
    path = f"{V1}/auth/sign-in"
    wrong = await browser(api).post(path, json={"email": "ada@shop.test", "password": "not-the-password"})
    unknown = await browser(api).post(path, json={"email": "who@shop.test", "password": "not-the-password"})
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json())
    assert wrong.status_code == 401
    async with api.app.state.sessions() as db:
        lines = list(await db.scalars(select(Activity).where(Activity.kind == "sign_in_failed")))
        team = await db.scalar(select(Team.id))
    assert sorted((line.team_id for line in lines), key=str) == sorted([team, None], key=str)
    assert all(line.details == {} and line.user_id is None for line in lines)


async def test_a_refused_body_does_not_send_the_password_back(api: Api) -> None:
    reply = await browser(api).post(
        f"{V1}/auth/sign-up", json={"email": "a@b.test", "password": "short", "name": "A", "team_name": "B"}
    )
    assert reply.status_code == 422 and "short" not in reply.text.replace("too_short", "")


async def test_a_session_ends_after_fourteen_days_and_records_when_it_was_seen(api: Api) -> None:
    client = browser(api)
    await sign_up(client, "ada@shop.test")
    token = client.cookies["rz_session"]
    async with api.app.state.sessions() as db:
        row = await db.scalar(select(SignInSession))
        seen = accounts.utc(row.last_seen_at)
        assert (await accounts.identify(db, token, None, later(minutes=4))).kind == "member"
        assert accounts.utc(row.last_seen_at) == seen
        assert (await accounts.identify(db, token, None, later(minutes=6))).kind == "member"
        assert accounts.utc(row.last_seen_at) > seen
        assert (await accounts.identify(db, token, None, later(days=15))).kind == "guest"
        assert (await accounts.identify(db, "made-up", None, later())).kind == "guest"


async def test_a_new_password_and_ending_sessions_sign_other_browsers_out(api: Api) -> None:
    here, there = browser(api), browser(api)
    await sign_up(here, "ada@shop.test")
    assert await signed_in(there, "ada@shop.test") == 200
    path = f"{V1}/me/password"
    wrong = {"current_password": "not-the-password", "new_password": "another-long-password"}
    assert (await here.post(path, json=wrong)).status_code == 403
    assert await kind(there) == "member"
    assert (await here.post(path, json=wrong | {"current_password": PASSWORD})).status_code == 200
    assert await kind(here) == "member" and await kind(there) == "guest"
    assert await signed_in(there, "ada@shop.test") == 401
    assert await signed_in(there, "ada@shop.test", "another-long-password") == 200

    [other] = [s for s in (await here.get(f"{V1}/me/sessions")).json() if not s["is_current"]]
    left = await here.delete(f"{V1}/me/sessions/{other['id']}")
    assert len(left.json()) == 1 and await kind(there) == "guest"
    assert await signed_in(there, "ada@shop.test", "another-long-password") == 200
    assert len((await here.delete(f"{V1}/me/sessions")).json()) == 1
    assert await kind(there) == "guest"


async def test_what_a_browser_added_moves_into_the_team(api: Api, templates: list[SeedTemplate]) -> None:
    client = browser(api)
    slug = await add_business(client, templates, "corner_shop")
    await sign_up(client, "ada@shop.test")
    async with api.app.state.sessions() as db:
        workspace = await db.scalar(select(Workspace).where(Workspace.slug == slug))
    assert workspace.owner_guest_hash is None and workspace.owner_team_id is not None
    await client.post(f"{V1}/auth/sign-out")
    assert (await client.get(f"{V1}/workspaces/{slug}")).status_code == 404
    elsewhere = browser(api)
    assert await signed_in(elsewhere, "ada@shop.test") == 200
    [mine] = [w for w in (await elsewhere.get(f"{V1}/workspaces")).json() if w["is_yours"]]
    assert mine["slug"] == slug

    # Signing in claims too.
    later_browser = browser(api)
    second = await add_business(later_browser, templates, "second_shop")
    assert await signed_in(later_browser, "ada@shop.test") == 200
    assert (await elsewhere.get(f"{V1}/workspaces/{second}")).status_code == 200


async def test_an_invite_works_once_and_for_a_week(api: Api, templates: list[SeedTemplate]) -> None:
    admin = browser(api)
    await sign_up(admin, "ada@shop.test")
    created = (await admin.post(f"{V1}/team/invites", json={"role": "approver"})).json()
    preview = (await browser(api).get(f"{V1}/invites/{created['token']}")).json()
    assert preview["team_name"] == "Corner shop" and preview["role"] == "approver"
    async with api.app.state.sessions() as db:
        with pytest.raises(NotFound):
            await accounts.preview_invite(db, created["token"], later(days=7, seconds=1))

    joiner = browser(api)
    slug = await add_business(joiner, templates, "brought_along")
    body = {"email": "sam@shop.test", "password": PASSWORD, "name": "Sam", "token": created["token"]}
    assert (await joiner.post(f"{V1}/auth/join", json=body)).json()["user"]["role"] == "approver"
    assert (await admin.get(f"{V1}/workspaces/{slug}")).status_code == 200
    twice = await browser(api).post(f"{V1}/auth/join", json=body | {"email": "eve@shop.test"})
    assert twice.status_code == 404
    assert (await browser(api).get(f"{V1}/invites/{created['token']}")).status_code == 404
    assert (await browser(api).get(f"{V1}/invites/wrong")).status_code == 404

    withdrawn = (await admin.post(f"{V1}/team/invites", json={"role": "viewer"})).json()
    team = (await admin.delete(f"{V1}/team/invites/{withdrawn['id']}")).json()
    assert team["invites"] == [] and len(team["members"]) == 2
    assert (await browser(api).get(f"{V1}/invites/{withdrawn['token']}")).status_code == 404


async def test_a_team_keeps_an_admin_and_a_removed_member_is_signed_out(api: Api) -> None:
    admin = browser(api)
    me = (await sign_up(admin, "ada@shop.test"))["user"]["id"]
    viewer = await member(api, admin, "viewer")
    other = (await viewer.get(f"{V1}/me")).json()["user"]["id"]
    assert (await admin.patch(f"{V1}/team/members/{me}", json={"role": "viewer"})).status_code == 409
    assert (await admin.delete(f"{V1}/team/members/{me}")).status_code == 409
    leave = await admin.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
    assert leave.status_code == 409

    promoted = await admin.patch(f"{V1}/team/members/{other}", json={"role": "admin"})
    assert promoted.status_code == 200
    assert "manage_team" in (await viewer.get(f"{V1}/me")).json()["can"]
    team = await viewer.delete(f"{V1}/team/members/{me}")
    assert [m["id"] for m in team.json()["members"]] == [other]
    assert await kind(admin) == "guest"
    assert await signed_in(admin, "ada@shop.test") == 401


async def test_a_member_can_leave_and_the_last_one_takes_the_team(
    api: Api, templates: list[SeedTemplate]
) -> None:
    admin = browser(api)
    await sign_up(admin, "ada@shop.test")
    slug = await add_business(admin, templates, "corner_shop")
    viewer = await member(api, admin, "viewer")
    myself = (await viewer.get(f"{V1}/me")).json()["user"]["id"]
    assert (await viewer.delete(f"{V1}/team/members/{myself}")).status_code == 403
    gone = await viewer.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
    assert gone.json()["kind"] == "guest"

    wrong = await admin.request("DELETE", f"{V1}/me", json={"password": "not-the-password"})
    assert wrong.status_code == 403
    await admin.post(f"{V1}/workspaces/{slug}/stream/control", json={"action": "start"})
    done = await admin.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
    assert done.status_code == 200 and await kind(admin) == "guest"
    async with api.app.state.sessions() as db:
        for table in (Team, User, SignInSession):
            assert await db.scalar(select(func.count()).select_from(table)) == 0
        assert await db.scalar(select(Workspace).where(Workspace.slug == slug)) is None
    assert slug not in api.app.state.streams.streams


async def test_a_ready_made_team_has_three_people_and_a_private_business(api: Api) -> None:
    client = browser(api)
    me = (await client.post(f"{V1}/auth/try-team")).json()
    assert me["team"]["is_demo"] and me["user"]["role"] == "admin"
    team = (await client.get(f"{V1}/team")).json()
    assert [m["role"] for m in team["members"]] == ["admin", "approver", "viewer"]
    assert all(m["email"].endswith("@example.com") for m in team["members"])
    [mine] = [w for w in (await client.get(f"{V1}/workspaces")).json() if w["is_yours"]]
    assert mine["name"].endswith("(your copy)") and mine["anchor_count"] > 0
    assert (await browser(api).get(f"{V1}/workspaces/{mine['slug']}")).status_code == 404

    second = browser(api)
    await second.post(f"{V1}/auth/try-team")
    viewer = team["members"][2]
    foreign = await second.post(f"{V1}/auth/switch", json={"member_id": viewer["id"]})
    assert foreign.status_code == 404
    became = await client.post(f"{V1}/auth/switch", json={"member_id": viewer["id"]})
    assert became.json()["user"]["role"] == "viewer" and became.json()["can"] == []
    assert await signed_in(browser(api), viewer["email"]) == 401
    change = {"current_password": "anything-at-all", "new_password": "another-long-password"}
    assert (await client.post(f"{V1}/me/password", json=change)).status_code == 403

    async with api.app.state.sessions() as db:
        assert await accounts.remove_expired_demo_teams(db, later(hours=23)) == []
        removed = await accounts.remove_expired_demo_teams(db, later(hours=25))
        assert mine["slug"] in removed and len(removed) == 2
        for table in (Team, User, SignInSession):
            assert await db.scalar(select(func.count()).select_from(table)) == 0
    assert await kind(client) == "guest"
    assert len((await client.get(f"{V1}/workspaces")).json()) == 6


async def test_only_a_demo_team_can_switch_members(api: Api) -> None:
    admin = browser(api)
    me = (await sign_up(admin, "ada@shop.test"))["user"]["id"]
    assert (await admin.post(f"{V1}/auth/switch", json={"member_id": me})).status_code == 403
    assert (await browser(api).post(f"{V1}/auth/switch", json={"member_id": me})).status_code == 403


@pytest.mark.parametrize(
    ("base", "headers", "is_secure"),
    [
        ("http://api", {}, False),
        ("https://api", {}, True),
        ("http://api", {"x-forwarded-proto": "https, http"}, True),
        ("https://api", {"x-forwarded-proto": "http"}, False),
    ],
)
async def test_cookies_are_locked_down(api: Api, base: str, headers: dict, is_secure: bool) -> None:
    client = browser(api, base, **headers)
    signed = await client.post(f"{V1}/auth/try-team")
    guest = await browser(api, base, **headers).post(
        f"{V1}/workspaces/fintech_checkout/stream/control", json={"action": "pause"}
    )
    for reply, name, days in ((signed, "rz_session", 14), (guest, "rz_guest", 365)):
        cookie = reply.headers["set-cookie"].lower()
        assert cookie.startswith(f"{name}=") and f"max-age={days * 86400}" in cookie
        assert "httponly" in cookie and "samesite=lax" in cookie and "path=/" in cookie
        assert ("secure" in cookie.split("; ")) == is_secure
    assert "set-cookie" not in (await browser(api).get(f"{V1}/workspaces")).headers


async def test_each_visitor_behind_the_proxy_has_their_own_limit(api: Api) -> None:
    api.app.state.settings.trusted_proxy_hops = 1
    body = {"email": "who@shop.test", "password": "not-the-password"}
    one = browser(api, **{"x-forwarded-for": "203.0.113.1"})
    replies = [(await one.post(f"{V1}/auth/sign-in", json=body)).status_code for _ in range(21)]
    assert replies == [401] * 20 + [429]
    assert (await one.post(f"{V1}/auth/try-team")).status_code == 429
    two = browser(api, **{"x-forwarded-for": "203.0.113.2"})
    assert (await two.post(f"{V1}/auth/sign-in", json=body)).status_code == 401
