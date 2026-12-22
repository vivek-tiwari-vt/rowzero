"""Accounts, sign-in sessions, teams and invites. Nothing here commits unless its docstring says so."""

import asyncio
import hashlib
import hmac
import secrets
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    HubAccount,
    Invite,
    OwnAi,
    SavedScreen,
    SignInSession,
    Team,
    User,
    Workspace,
)
from app.schemas.accounts import (
    InviteCreated,
    InviteOut,
    InvitePreview,
    JoinTeam,
    Me,
    MemberOut,
    ProfileUpdate,
    Role,
    SessionOut,
    SignUp,
    TeamOut,
    TeamSummary,
    UserOut,
)
from app.schemas.record import NOTIFY_KINDS
from app.services.access import Forbidden, Viewer, require, require_member
from app.services.activity import record
from app.services.seeder import add_template, load_templates
from app.services.workspaces import Conflict, NotFound, Rejected, delete_workspace, remove_own_ais

SESSION_DAYS = 14
GUEST_DAYS = 365
INVITE_DAYS = 7
DEMO_TEAM_HOURS = 24
SEEN_EVERY = timedelta(minutes=5)
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1
DEMO_PEOPLE: tuple[tuple[str, Role], ...] = (
    ("Priya Shah", "admin"),
    ("Sam Okafor", "approver"),
    ("Maria Lopez", "viewer"),
)
TAKEN = "That address already has an account. Sign in instead."
NO_INVITE = "This invite link is not valid any more. Ask for a new one."
DEMO_ACCOUNT = "This is a demo account. It is removed by itself after a day."


class SignInFailed(PermissionError):
    pass


def utc(value: datetime) -> datetime:
    """SQLite gives times back without a zone; every stored time is UTC."""
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p)


async def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = await asyncio.to_thread(scrypt, password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${key.hex()}"


@lru_cache
def nobody() -> str:
    """A hash no password matches, so an unknown address costs the same work as a wrong password."""
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${bytes(16).hex()}${bytes(64).hex()}"


async def password_matches(password: str, stored: str | None) -> bool:
    _, n, r, p, salt, key = (stored or nobody()).split("$")
    found = await asyncio.to_thread(scrypt, password, bytes.fromhex(salt), int(n), int(r), int(p))
    return hmac.compare_digest(found, bytes.fromhex(key)) and stored is not None


def device_name(user_agent: str) -> str:
    """A short name such as "Chrome on Mac". Order matters: Edge also says Chrome, iPhones also say Mac."""
    browsers = {
        "Edg": "Edge",
        "OPR": "Opera",
        "Firefox": "Firefox",
        "FxiOS": "Firefox",
        "Chrome": "Chrome",
        "CriOS": "Chrome",
        "Safari": "Safari",
    }
    systems = {
        "iPhone": "iPhone",
        "iPad": "iPad",
        "Android": "Android",
        "Windows": "Windows",
        "Mac OS": "Mac",
        "Linux": "Linux",
    }
    browser = next((name for mark, name in browsers.items() if mark in user_agent), "A browser")
    system = next((name for mark, name in systems.items() if mark in user_agent), None)
    return f"{browser} on {system}" if system else browser


async def identify(
    session: AsyncSession, session_token: str | None, guest_token: str | None, now: datetime
) -> Viewer:
    """Who holds these cookies. An unknown or expired session is a guest."""
    guest_hash = digest(guest_token) if guest_token else None
    if session_token:
        found = (
            await session.execute(
                select(SignInSession, User, Team)
                .join(User, User.id == SignInSession.user_id)
                .join(Team, Team.id == User.team_id)
                .where(SignInSession.token_hash == digest(session_token))
            )
        ).first()
        if found is not None and utc(found[0].expires_at) > now:
            signed_in, user, team = found
            if now - utc(signed_in.last_seen_at) >= SEEN_EVERY:
                signed_in.last_seen_at = now
            return Viewer("member", user, team, guest_hash)
    return Viewer("guest", guest_hash=guest_hash)


def me(viewer: Viewer) -> Me:
    user, team = viewer.user, viewer.team
    return Me(
        kind="member" if user else "guest",
        user=UserOut.model_validate(user, from_attributes=True) if user else None,
        team=TeamSummary.model_validate(team, from_attributes=True) if team else None,
        can=list(viewer.can),
    )


async def end_session(session: AsyncSession, token: str | None) -> None:
    if token:
        await session.execute(delete(SignInSession).where(SignInSession.token_hash == digest(token)))


async def start_session(
    session: AsyncSession, user: User, team: Team, device: str, now: datetime, replaces: str | None
) -> tuple[str, Viewer]:
    """A new session for this browser in place of the one it had. Returns the cookie value and who it is."""
    await end_session(session, replaces)
    token = new_token()
    session.add(
        SignInSession(
            user_id=user.id,
            token_hash=digest(token),
            device=device,
            last_seen_at=now,
            expires_at=now + timedelta(days=SESSION_DAYS),
        )
    )
    return token, Viewer("member", user, team)


async def claim(session: AsyncSession, team: Team, guest_hash: str | None) -> None:
    """Moves what this browser added as a guest into the team. Never into a demo team, which is removed."""
    if guest_hash is None or team.is_demo:
        return
    for table in (Workspace, SavedScreen, OwnAi):
        await session.execute(
            update(table)
            .where(table.owner_guest_hash == guest_hash)
            .values(owner_team_id=team.id, owner_guest_hash=None)
        )


async def add_user(
    session: AsyncSession, team: Team, email: str, password: str, name: str, role: Role
) -> User:
    hashed = await hash_password(password)
    if await session.scalar(select(User.id).where(User.email == email)):
        raise Conflict(TAKEN)
    user = User(team_id=team.id, email=email, name=name, password_hash=hashed, role=role, muted_kinds=[])
    session.add(user)
    try:
        await session.flush()
    except IntegrityError as error:  # the same address signed up a moment ago
        raise Conflict(TAKEN) from error
    return user


async def sign_up(
    session: AsyncSession, body: SignUp, viewer: Viewer, device: str, now: datetime, replaces: str | None
) -> tuple[str, Viewer]:
    team = Team(name=body.team_name, is_demo=False)
    session.add(team)
    await session.flush()
    user = await add_user(session, team, body.email, body.password, body.name, "admin")
    await claim(session, team, viewer.guest_hash)
    record(session, "signed_up", Viewer("member", user, team))
    return await start_session(session, user, team, device, now, replaces)


async def sign_in(
    session: AsyncSession,
    email: str,
    password: str,
    viewer: Viewer,
    device: str,
    now: datetime,
    replaces: str | None,
) -> tuple[str, Viewer]:
    """Commits the record of a failed attempt before raising."""
    user = await session.scalar(select(User).where(User.email == email.strip().lower()))
    if not await password_matches(password, user.password_hash if user else None):
        line = record(session, "sign_in_failed", Viewer("guest"))
        line.team_id = user.team_id if user else None
        await session.commit()
        raise SignInFailed("That email address and password do not match an account.")
    team = await session.get(Team, user.team_id)
    await claim(session, team, viewer.guest_hash)
    record(session, "signed_in", Viewer("member", user, team))
    return await start_session(session, user, team, device, now, replaces)


async def open_invite(session: AsyncSession, token: str, now: datetime) -> Invite:
    invite = await session.scalar(select(Invite).where(Invite.token_hash == digest(token)))
    if invite is None or invite.used_at is not None or utc(invite.expires_at) <= now:
        raise NotFound(NO_INVITE)
    return invite


async def preview_invite(session: AsyncSession, token: str, now: datetime) -> InvitePreview:
    invite = await open_invite(session, token, now)
    team = await session.get(Team, invite.team_id)
    return InvitePreview(team_name=team.name, role=invite.role, expires_at=utc(invite.expires_at))


async def join(
    session: AsyncSession, body: JoinTeam, viewer: Viewer, device: str, now: datetime, replaces: str | None
) -> tuple[str, Viewer]:
    invite = await open_invite(session, body.token, now)
    # Locked so that the last member cannot take the team away while this one joins it.
    team = await session.get(Team, invite.team_id, with_for_update=True)
    if team is None:
        raise NotFound(NO_INVITE)
    user = await add_user(session, team, body.email, body.password, body.name, invite.role)
    used = await session.execute(
        update(Invite).where(Invite.id == invite.id, Invite.used_at.is_(None)).values(used_at=now)
    )
    if used.rowcount != 1:
        raise NotFound(NO_INVITE)
    await claim(session, team, viewer.guest_hash)
    record(session, "member_joined", Viewer("member", user, team), role=user.role)
    return await start_session(session, user, team, device, now, replaces)


async def try_team(
    session: AsyncSession,
    datasets_dir: Path,
    pii_key: bytes,
    device: str,
    now: datetime,
    replaces: str | None,
) -> tuple[str, Viewer]:
    """A team of invented people with a private copy of the smallest demo business, signed in as its admin."""
    team = Team(name="Northside team", is_demo=True, created_at=now)
    session.add(team)
    await session.flush()
    users = [
        User(
            team_id=team.id,
            email=f"{name.split()[0].lower()}.{team.id.hex[:10]}@example.com",
            name=name,
            password_hash=None,
            role=role,
            muted_kinds=[],
            created_at=now + timedelta(microseconds=order),
        )
        for order, (name, role) in enumerate(DEMO_PEOPLE)
    ]
    session.add_all(users)
    await session.flush()
    admin = Viewer("member", users[0], team)
    template = min(
        load_templates(datasets_dir),
        key=lambda t: len(t.anchors) + len(t.validation) + len(t.stream) + len(t.holdout),
    )
    copy = await add_template(
        session,
        template,
        pii_key,
        slug=f"{template.slug[:31]}_{secrets.token_hex(4)}",
        name=f"{template.name} (your copy)",
        owner_team_id=team.id,
    )
    record(session, "signed_up", admin)
    record(session, "business_added", admin, copy)
    return await start_session(session, users[0], team, device, now, replaces)


async def switch(
    session: AsyncSession,
    member_id: uuid.UUID,
    viewer: Viewer,
    device: str,
    now: datetime,
    replaces: str | None,
) -> tuple[str, Viewer]:
    require_member(viewer)
    if not viewer.team.is_demo:
        raise Forbidden("Only a demo team lets you become another of its members.")
    user = await member_of(session, member_id, viewer)
    if user.password_hash is not None:
        raise Forbidden("This member has a password. Only they can sign in as themselves.")
    record(session, "signed_in", Viewer("member", user, viewer.team))
    return await start_session(session, user, viewer.team, device, now, replaces)


async def sign_out(session: AsyncSession, viewer: Viewer, token: str | None) -> None:
    await end_session(session, token)
    if viewer.user:
        record(session, "signed_out", viewer)


async def update_profile(session: AsyncSession, body: ProfileUpdate, viewer: Viewer) -> Viewer:
    require_member(viewer)
    user = await session.get(User, viewer.user.id)
    if body.name is not None:
        user.name = body.name
    if body.muted_kinds is not None:
        if unknown := set(body.muted_kinds) - set(NOTIFY_KINDS):
            raise Rejected(f"{len(unknown)} of these are not kinds of notification.")
        user.muted_kinds = body.muted_kinds
    record(session, "profile_changed", viewer)
    return Viewer("member", user, viewer.team, viewer.guest_hash)


async def own_user(session: AsyncSession, password: str, viewer: Viewer) -> User:
    """The viewer's account, once they have shown they know its password."""
    require_member(viewer)
    user = await session.get(User, viewer.user.id)
    if user.password_hash is None:
        raise Forbidden(DEMO_ACCOUNT)
    if not await password_matches(password, user.password_hash):
        raise Forbidden("That is not your current password.")
    return user


async def change_password(
    session: AsyncSession, current: str, new: str, viewer: Viewer, token: str | None
) -> None:
    user = await own_user(session, current, viewer)
    user.password_hash = await hash_password(new)
    await session.execute(
        delete(SignInSession).where(
            SignInSession.user_id == user.id, SignInSession.token_hash != digest(token or "")
        )
    )
    record(session, "password_changed", viewer)


async def list_sessions(
    session: AsyncSession, viewer: Viewer, token: str | None, now: datetime
) -> list[SessionOut]:
    require_member(viewer)
    found = await session.scalars(
        select(SignInSession)
        .where(SignInSession.user_id == viewer.user.id)
        .order_by(SignInSession.last_seen_at.desc(), SignInSession.id)
    )
    current = digest(token or "")
    return [
        SessionOut(
            id=row.id,
            device=row.device,
            created_at=utc(row.created_at),
            last_seen_at=utc(row.last_seen_at),
            is_current=row.token_hash == current,
        )
        for row in found
        if utc(row.expires_at) > now
    ]


async def drop_session(session: AsyncSession, session_id: uuid.UUID, viewer: Viewer) -> None:
    row = await session.get(SignInSession, session_id)
    if row is None or viewer.user is None or row.user_id != viewer.user.id:
        raise NotFound(f"You have no session with the id {session_id}.")
    await session.delete(row)
    record(session, "signed_out", viewer)


async def drop_other_sessions(session: AsyncSession, viewer: Viewer, token: str | None) -> None:
    require_member(viewer)
    ended = await session.execute(
        delete(SignInSession).where(
            SignInSession.user_id == viewer.user.id, SignInSession.token_hash != digest(token or "")
        )
    )
    if ended.rowcount:
        record(session, "signed_out", viewer, sessions=ended.rowcount)


async def team_out(session: AsyncSession, viewer: Viewer, now: datetime) -> TeamOut:
    require_member(viewer)
    team = await session.get(Team, viewer.team.id, populate_existing=True)
    members = await session.scalars(
        select(User).where(User.team_id == team.id).order_by(User.created_at, User.id)
    )
    invites = await session.scalars(
        select(Invite)
        .where(Invite.team_id == team.id, Invite.used_at.is_(None))
        .order_by(Invite.created_at, Invite.id)
    )
    return TeamOut(
        id=team.id,
        name=team.name,
        is_demo=team.is_demo,
        members=[
            MemberOut(
                id=user.id,
                name=user.name,
                email=user.email,
                role=user.role,
                joined_at=utc(user.created_at),
                is_you=user.id == viewer.user.id,
            )
            for user in members
        ],
        invites=[invite_out(invite) for invite in invites if utc(invite.expires_at) > now],
    )


def invite_out(invite: Invite) -> InviteOut:
    return InviteOut(
        id=invite.id,
        role=invite.role,
        created_at=utc(invite.created_at),
        expires_at=utc(invite.expires_at),
    )


async def rename_team(session: AsyncSession, name: str, viewer: Viewer) -> None:
    require(viewer, "manage_team")
    team = await session.get(Team, viewer.team.id)
    team.name = name
    record(session, "team_renamed", viewer)


async def create_invite(session: AsyncSession, role: Role, viewer: Viewer, now: datetime) -> InviteCreated:
    require(viewer, "manage_team")
    if viewer.team.is_demo:
        raise Forbidden("A demo team cannot invite people. Create your own team first.")
    token = new_token()
    invite = Invite(
        team_id=viewer.team.id,
        role=role,
        token_hash=digest(token),
        created_at=now,
        expires_at=now + timedelta(days=INVITE_DAYS),
    )
    session.add(invite)
    record(session, "invite_created", viewer, role=role)
    await session.flush()
    return InviteCreated(**invite_out(invite).model_dump(), token=token)


async def revoke_invite(session: AsyncSession, invite_id: uuid.UUID, viewer: Viewer) -> None:
    invite = await session.get(Invite, invite_id)
    if invite is None or viewer.team is None or invite.team_id != viewer.team.id:
        raise NotFound(f"Your team has no invite with the id {invite_id}.")
    require(viewer, "manage_team")
    record(session, "invite_withdrawn", viewer, role=invite.role)
    await session.delete(invite)


async def member_of(session: AsyncSession, member_id: uuid.UUID, viewer: Viewer) -> User:
    user = await session.get(User, member_id)
    if user is None or viewer.team is None or user.team_id != viewer.team.id:
        raise NotFound(f"Your team has no member with the id {member_id}.")
    return user


async def lock_team(session: AsyncSession, team_id: uuid.UUID) -> None:
    """Holds the team's row until the commit, so joining, leaving and role changes take turns."""
    await session.execute(select(Team.id).where(Team.id == team_id).with_for_update())


async def keep_an_admin(session: AsyncSession, leaving: User) -> None:
    """Call before an admin is removed or changes role."""
    await lock_team(session, leaving.team_id)
    admins = await session.scalar(
        select(func.count()).select_from(User).where(User.team_id == leaving.team_id, User.role == "admin")
    )
    if leaving.role == "admin" and admins == 1:
        raise Conflict("A team needs an admin. Make another member an admin first.")


async def change_role(session: AsyncSession, member_id: uuid.UUID, role: Role, viewer: Viewer) -> None:
    user = await member_of(session, member_id, viewer)
    require(viewer, "manage_team")
    if user.role == role:
        return
    await keep_an_admin(session, user)
    record(session, "role_changed", viewer, role=role, previous=user.role)
    user.role = role


async def delete_user(session: AsyncSession, user: User) -> None:
    await session.execute(delete(SignInSession).where(SignInSession.user_id == user.id))
    await session.execute(delete(User).where(User.id == user.id))


async def remove_member(session: AsyncSession, member_id: uuid.UUID, viewer: Viewer) -> None:
    user = await member_of(session, member_id, viewer)
    require(viewer, "manage_team")
    await keep_an_admin(session, user)
    record(session, "member_removed", viewer, role=user.role)
    await delete_user(session, user)


Forget = Callable[[str], Awaitable[None]]
Halt = Callable[[uuid.UUID, list[uuid.UUID]], Awaitable[None]]
"""Stops the machines of a team and of its own AIs before anything of them is removed, or raises."""


async def delete_account(
    session: AsyncSession, password: str, viewer: Viewer, forget: Forget, halt: Halt
) -> list[str]:
    """Removes the viewer. The last member takes the team and its businesses; `forget` stops their replays.

    Returns the slugs of the removed businesses.
    """
    user = await own_user(session, password, viewer)
    await lock_team(session, user.team_id)
    others = await session.scalar(
        select(func.count()).select_from(User).where(User.team_id == user.team_id, User.id != user.id)
    )
    removed: list[str] = []
    if others:
        await keep_an_admin(session, user)
        await delete_user(session, user)
    else:
        removed = await delete_team(session, viewer.team, viewer, forget, halt)
    record(session, "member_removed", viewer, role=user.role)
    return removed


async def delete_team(
    session: AsyncSession, team: Team, actor: Viewer, forget: Forget | None = None, halt: Halt | None = None
) -> list[str]:
    """Removes the team, its people and everything it owns. Returns the slugs of the removed businesses."""

    async def held() -> tuple[list[Workspace], list[uuid.UUID]]:
        owned = list(await session.scalars(select(Workspace).where(Workspace.owner_team_id == team.id)))
        # Also the team's copies inside public demos.
        theirs = or_(
            OwnAi.owner_team_id == team.id, OwnAi.workspace_id.in_([workspace.id for workspace in owned])
        )
        return owned, list(await session.scalars(select(OwnAi.id).where(theirs)))

    owned, copies = await held()
    await session.commit()  # only reads so far; the two below use sessions of their own
    if halt:
        await halt(team.id, copies)
        await session.commit()  # it read what is to be removed; none held while the replays end
    if forget:  # before the first write, so a replay that is saving can finish
        for workspace in owned:
            await forget(workspace.slug)
    await lock_team(session, team.id)  # the commit above let go of it
    # Someone may have joined, or added something, while nothing held the team.
    if actor.user:
        others = select(User.id).where(User.team_id == team.id, User.id != actor.user.id)
        if await session.scalar(others.limit(1)):
            raise Conflict("Someone joined your team in the meantime. Try again.")
    owned, copies = await held()
    await remove_own_ais(session, copies)
    await session.execute(delete(HubAccount).where(HubAccount.team_id == team.id))
    for workspace in owned:
        await delete_workspace(session, workspace)
        record(session, "business_removed", actor)
    await session.execute(delete(SavedScreen).where(SavedScreen.owner_team_id == team.id))
    await session.execute(delete(Invite).where(Invite.team_id == team.id))
    members = select(User.id).where(User.team_id == team.id)
    await session.execute(delete(SignInSession).where(SignInSession.user_id.in_(members)))
    await session.execute(delete(User).where(User.team_id == team.id))
    await session.execute(delete(Team).where(Team.id == team.id))
    return [workspace.slug for workspace in owned]


async def remove_expired_demo_teams(
    session: AsyncSession, now: datetime, forget: Forget | None = None, halt: Halt | None = None
) -> list[str]:
    """Deletes demo teams older than a day with all they own and returns the removed slugs.

    Commits team by team. `forget` and `halt` end what is at work before its rows go.
    """
    cutoff = now - timedelta(hours=DEMO_TEAM_HOURS)
    slugs: list[str] = []
    for team in list(await session.scalars(select(Team).where(Team.is_demo))):
        if utc(team.created_at) < cutoff:
            slugs += await delete_team(session, team, Viewer("system", team=team), forget, halt)
            await session.commit()
    return slugs
