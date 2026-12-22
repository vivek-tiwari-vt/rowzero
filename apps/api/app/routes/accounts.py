from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Request, Response

from app.routes.deps import SESSION_COOKIE, Who, limit_auth, set_cookie
from app.schemas.accounts import (
    AccountDelete,
    DemoSwitch,
    InviteCreate,
    InviteCreated,
    InvitePreview,
    JoinTeam,
    Me,
    PasswordChange,
    ProfileUpdate,
    RoleChange,
    SessionOut,
    SignIn,
    SignUp,
    TeamOut,
    TeamUpdate,
)
from app.services import accounts
from app.services.access import GUEST, Viewer
from app.services.own_ai import store

router = APIRouter()


def arrival(request: Request) -> tuple[str, datetime, str | None]:
    """What a new session is made from: the device's name, the time, and the session it replaces."""
    return (
        accounts.device_name(request.headers.get("user-agent", "")),
        datetime.now(UTC),
        request.cookies.get(SESSION_COOKIE),
    )


def welcome(request: Request, response: Response, started: tuple[str, Viewer]) -> Me:
    token, who = started
    set_cookie(request, response, SESSION_COOKIE, token, accounts.SESSION_DAYS)
    return accounts.me(who)


def farewell(response: Response) -> Me:
    response.delete_cookie(SESSION_COOKIE, path="/")
    return accounts.me(GUEST)


@router.get("/me")
async def get_me(who: Who) -> Me:
    return accounts.me(who)


@router.post("/auth/sign-up")
async def sign_up(body: SignUp, request: Request, response: Response, who: Who) -> Me:
    limit_auth(request)
    async with request.app.state.sessions() as session:
        started = await accounts.sign_up(session, body, who, *arrival(request))
        await session.commit()
    return welcome(request, response, started)


@router.post("/auth/sign-in")
async def sign_in(body: SignIn, request: Request, response: Response, who: Who) -> Me:
    limit_auth(request)
    async with request.app.state.sessions() as session:
        started = await accounts.sign_in(session, body.email, body.password, who, *arrival(request))
        await session.commit()
    return welcome(request, response, started)


@router.post("/auth/join")
async def join(body: JoinTeam, request: Request, response: Response, who: Who) -> Me:
    limit_auth(request)
    async with request.app.state.sessions() as session:
        started = await accounts.join(session, body, who, *arrival(request))
        await session.commit()
    return welcome(request, response, started)


@router.post("/auth/try-team")
async def try_team(request: Request, response: Response) -> Me:
    limit_auth(request)
    settings = request.app.state.settings
    async with request.app.state.sessions() as session:
        started = await accounts.try_team(
            session, settings.datasets_dir, settings.pii_hash_secret.encode(), *arrival(request)
        )
        await session.commit()
    return welcome(request, response, started)


@router.post("/auth/switch")
async def switch(body: DemoSwitch, request: Request, response: Response, who: Who) -> Me:
    async with request.app.state.sessions() as session:
        started = await accounts.switch(session, body.member_id, who, *arrival(request))
        await session.commit()
    return welcome(request, response, started)


@router.post("/auth/sign-out")
async def sign_out(request: Request, response: Response, who: Who) -> Me:
    async with request.app.state.sessions() as session:
        await accounts.sign_out(session, who, request.cookies.get(SESSION_COOKIE))
        await session.commit()
    return farewell(response)


@router.patch("/me")
async def update_me(body: ProfileUpdate, request: Request, who: Who) -> Me:
    async with request.app.state.sessions() as session:
        updated = await accounts.update_profile(session, body, who)
        await session.commit()
    return accounts.me(updated)


@router.post("/me/password")
async def change_password(body: PasswordChange, request: Request, who: Who) -> Me:
    limit_auth(request)
    async with request.app.state.sessions() as session:
        await accounts.change_password(
            session,
            body.current_password,
            body.new_password,
            who,
            request.cookies.get(SESSION_COOKIE),
        )
        await session.commit()
    return accounts.me(who)


@router.delete("/me")
async def delete_me(body: AccountDelete, request: Request, response: Response, who: Who) -> Me:
    limit_auth(request)
    state = request.app.state
    async with state.sessions() as session:
        files: list[str] = []

        async def halt(team_id: UUID, own_ai_ids: list[UUID]) -> None:
            await store.stop_machines(state.own, who, team_id=team_id, own_ai_ids=own_ai_ids)
            files.extend(await store.files_of(session, own_ai_ids))

        removed = await accounts.delete_account(session, body.password, who, state.streams.forget, halt)
        await session.commit()
    await store.forget_files(state.own, files)
    for slug in removed:
        await state.gpu.drop(slug)
    return farewell(response)


async def sessions_of(request: Request, who: Viewer) -> list[SessionOut]:
    async with request.app.state.sessions() as session:
        return await accounts.list_sessions(
            session, who, request.cookies.get(SESSION_COOKIE), datetime.now(UTC)
        )


@router.get("/me/sessions")
async def sessions(request: Request, who: Who) -> list[SessionOut]:
    return await sessions_of(request, who)


@router.delete("/me/sessions/{session_id}")
async def end_session(session_id: UUID, request: Request, who: Who) -> list[SessionOut]:
    async with request.app.state.sessions() as session:
        await accounts.drop_session(session, session_id, who)
        await session.commit()
    return await sessions_of(request, who)


@router.delete("/me/sessions")
async def end_other_sessions(request: Request, who: Who) -> list[SessionOut]:
    async with request.app.state.sessions() as session:
        await accounts.drop_other_sessions(session, who, request.cookies.get(SESSION_COOKIE))
        await session.commit()
    return await sessions_of(request, who)


async def team_of(request: Request, who: Viewer) -> TeamOut:
    async with request.app.state.sessions() as session:
        return await accounts.team_out(session, who, datetime.now(UTC))


@router.get("/team")
async def team(request: Request, who: Who) -> TeamOut:
    return await team_of(request, who)


@router.patch("/team")
async def rename_team(body: TeamUpdate, request: Request, who: Who) -> TeamOut:
    async with request.app.state.sessions() as session:
        await accounts.rename_team(session, body.name, who)
        await session.commit()
    return await team_of(request, who)


@router.post("/team/invites", status_code=201)
async def invite(body: InviteCreate, request: Request, who: Who) -> InviteCreated:
    async with request.app.state.sessions() as session:
        created = await accounts.create_invite(session, body.role, who, datetime.now(UTC))
        await session.commit()
    return created


@router.delete("/team/invites/{invite_id}")
async def revoke_invite(invite_id: UUID, request: Request, who: Who) -> TeamOut:
    async with request.app.state.sessions() as session:
        await accounts.revoke_invite(session, invite_id, who)
        await session.commit()
    return await team_of(request, who)


@router.patch("/team/members/{member_id}")
async def change_role(member_id: UUID, body: RoleChange, request: Request, who: Who) -> TeamOut:
    async with request.app.state.sessions() as session:
        await accounts.change_role(session, member_id, body.role, who)
        await session.commit()
    return await team_of(request, who)


@router.delete("/team/members/{member_id}")
async def remove_member(member_id: UUID, request: Request, response: Response, who: Who) -> TeamOut:
    """Removing yourself answers with the team as you leave it and signs this browser out."""
    async with request.app.state.sessions() as session:
        before = await accounts.team_out(session, who, datetime.now(UTC)) if who.user else None
        await accounts.remove_member(session, member_id, who)
        await session.commit()
    if member_id == who.user.id:
        response.delete_cookie(SESSION_COOKIE, path="/")
        before.members = [member for member in before.members if member.id != member_id]
        return before
    return await team_of(request, who)


@router.get("/invites/{token}")
async def invite_preview(token: str, request: Request) -> InvitePreview:
    async with request.app.state.sessions() as session:
        return await accounts.preview_invite(session, token, datetime.now(UTC))
