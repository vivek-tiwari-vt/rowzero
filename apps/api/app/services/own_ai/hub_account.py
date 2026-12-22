"""A team's Hugging Face account. Its token is stored encrypted and never sent back."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import HubAccount
from app.schemas.own_ai import HubAccountOut
from app.services.access import Forbidden, Viewer, require, require_member
from app.services.activity import record
from app.services.own_ai.hub import seal_token
from app.services.own_ai.store import Own
from app.services.workspaces import Rejected


def _admin(who: Viewer) -> None:
    require_member(who)
    require(who, "manage_team")
    if who.team.is_demo:
        raise Forbidden("A demo team cannot connect an account. Create your own team first.")


async def _account(session: AsyncSession, who: Viewer) -> HubAccount | None:
    return await session.scalar(select(HubAccount).where(HubAccount.team_id == who.team.id))


def _out(own_ai: Own, who: Viewer, account: HubAccount | None) -> HubAccountOut:
    may = who.user is not None and "manage_team" in who.can and not who.team.is_demo
    return HubAccountOut(
        is_connected=account is not None,
        can_connect=may and bool(own_ai.settings.secrets_key.get_secret_value()),
        username=account.username if account else None,
    )


async def show(own_ai: Own, session: AsyncSession, who: Viewer) -> HubAccountOut:
    """Anyone may ask; only a member has an account to show."""
    return _out(own_ai, who, await _account(session, who) if who.team else None)


async def connect(own_ai: Own, session: AsyncSession, who: Viewer, token: str) -> HubAccountOut:
    _admin(who)
    key = own_ai.settings.secrets_key.get_secret_value()
    if not key:
        raise Rejected("Set SECRETS_KEY first: the token is stored encrypted with it.")
    sealed = seal_token(token, key)
    await session.commit()  # no connection waits for Hugging Face
    username = await own_ai.hub().whoami(token)
    account = await _account(session, who)
    if account is None:
        account = HubAccount(team_id=who.team.id)
        session.add(account)
    account.username, account.sealed_token = username, sealed
    record(session, "hub_connected", who)
    return _out(own_ai, who, account)


async def disconnect(own_ai: Own, session: AsyncSession, who: Viewer) -> HubAccountOut:
    _admin(who)
    account = await _account(session, who)
    if account:
        await session.delete(account)
        record(session, "hub_disconnected", who)
    return _out(own_ai, who, None)
