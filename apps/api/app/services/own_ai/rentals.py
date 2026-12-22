"""The only code that starts a machine, and the watch over what the running ones cost.

Money rule: a rental that is not stopped reserves its whole approved limit, and its cost is counted from the
moment Nebius was asked, so every doubt is counted dear.
"""

import asyncio
import uuid
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import ROUND_CEILING, ROUND_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.models.entities import Rental, Team
from app.schemas.own_ai import CannotRent
from app.services.access import SYSTEM, Viewer
from app.services.activity import record
from app.services.own_ai.nebius_cloud import (
    PREFIX,
    Cloud,
    CloudError,
    EndpointSpec,
    JobSpec,
    NebiusCloud,
    Refused,
    Remote,
)
from app.services.workspaces import Rejected

__all__ = ["Cloud", "CloudError", "EndpointSpec", "JobSpec", "Rentals", "connect", "may_rent"]

# The heartbeat calls `beat` at least this often. One beat asks a machine to stop and the next hears that it
# did, so stopping starts two beats before the limit would be passed.
BEAT = timedelta(seconds=60)
IDLE = timedelta(minutes=15)
LONGEST_UP = timedelta(hours=2)
# How long Nebius may take to show a machine it was just asked for.
APPEARS_WITHIN = timedelta(minutes=10)
LOCK_KEY = 0x524F575A


def may_rent(
    viewer: Viewer,
    *,
    is_connected: bool,
    limit_usd: Decimal,
    committed_usd: Decimal,
    ask_usd: Decimal,
    is_running: bool,
) -> CannotRent | None:
    """Rule 1 of 9.1. `viewer.team` must be read fresh; `is_running` means a machine in the way of this one."""
    if not is_connected:
        return "not_connected"
    if limit_usd <= 0:
        return "no_limit_set"
    if viewer.kind != "member" or viewer.team is None:
        return "sign_in"
    if not viewer.team.can_rent or viewer.team.is_demo:
        return "team_not_allowed"
    if "spend_money" not in viewer.can:
        return "not_allowed"
    if ask_usd <= 0 or committed_usd + ask_usd > limit_usd:
        return "over_limit"
    if is_running:
        return "already_running"
    return None


def _aware(moment: datetime) -> datetime:
    """SQLite gives back naive times."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def _cost(rental: Rental, until: datetime) -> Decimal:
    seconds = Decimal(max((until - _aware(rental.started_at)).total_seconds(), 0))
    return (rental.usd_per_hour * seconds / 3600).quantize(Decimal("0.0001"), rounding=ROUND_UP)


def _note(
    session: AsyncSession, kind: str, rental: Rental, actor: Viewer = SYSTEM, **details: object
) -> None:
    # No workspace: in a public demo the line would show one team's spending to everyone.
    line = record(
        session,
        kind,
        actor,
        name=rental.own_ai_name,
        machine=rental.kind,
        gpu=rental.gpu,
        spent_usd=float(rental.spent_usd or 0),
        **details,
    )
    line.team_id = rental.team_id


class Rentals:
    """One per process: its lock is what stops two requests from renting two machines."""

    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], cloud: Cloud | None, limit_usd: Decimal
    ) -> None:
        self.sessions = sessions
        self.cloud = cloud
        self.limit_usd = limit_usd
        self._lock = asyncio.Lock()
        # Until one listing shows nothing of ours that the table does not expect, every beat looks again.
        self._is_unchecked = True

    async def cannot(
        self,
        session: AsyncSession,
        viewer: Viewer,
        ask_usd: Decimal,
        kind: str,
        own_ai_id: uuid.UUID,
    ) -> CannotRent | None:
        """Why this person cannot rent this now, or None. Endpoints are one per own AI, jobs one in all."""
        team = (
            await session.get(Team, viewer.team.id, populate_existing=True)
            if viewer.team is not None
            else None
        )
        rows = (await session.scalars(select(Rental))).all()
        committed = sum(
            (r.spent_usd if r.stopped_at else max(r.limit_usd, r.spent_usd) for r in rows), Decimal(0)
        )
        is_running = any(
            r.stopped_at is None and r.kind == kind and (kind == "job" or r.own_ai_id == own_ai_id)
            for r in rows
        )
        return may_rent(
            replace(viewer, team=team),
            is_connected=self.cloud is not None,
            limit_usd=self.limit_usd,
            committed_usd=committed,
            ask_usd=ask_usd,
            is_running=is_running,
        )

    async def start(
        self,
        now: datetime,
        viewer: Viewer,
        *,
        own_ai_id: uuid.UUID,
        own_ai_name: str,
        own_model_id: uuid.UUID | None,
        machine: JobSpec | EndpointSpec,
        usd_per_hour: Decimal,
        limit_usd: Decimal,
    ) -> Rental:
        """Rent a machine. `usd_per_hour` includes its disk; `limit_usd` is what the person approved.

        Raises `Rejected` with a `CannotRent` word. A returned rental may already be `failed` (Nebius refused,
        see `error`), or have no `remote_id` yet because the answer was lost; `beat` then finds it.
        """
        kind = "job" if isinstance(machine, JobSpec) else "endpoint"
        async with self._lock:
            async with self.sessions() as session:
                if session.get_bind().dialect.name == "postgresql":
                    # Holds a second process back until this row is written.
                    await session.execute(select(func.pg_advisory_xact_lock(LOCK_KEY)))
                reason = await self.cannot(session, viewer, limit_usd, kind, own_ai_id)
                if reason:
                    raise Rejected(reason)
                rental = Rental(
                    own_ai_id=own_ai_id,
                    own_ai_name=own_ai_name,
                    own_model_id=own_model_id,
                    team_id=viewer.team.id,
                    kind=kind,
                    name=f"{PREFIX}{kind}-{uuid.uuid4().hex[:12]}",
                    gpu=machine.gpu,
                    usd_per_hour=usd_per_hour,
                    limit_usd=limit_usd,
                    spent_usd=Decimal(0),
                    state="starting",
                    used={},
                    started_at=now,
                )
                session.add(rental)
                _note(session, "gpu_started", rental, viewer, limit_usd=float(limit_usd))
                await session.commit()

                try:
                    if isinstance(machine, JobSpec):
                        # Nebius's own limit, for when this server is not there to stop it.
                        hours = int((limit_usd / usd_per_hour).to_integral_value(ROUND_CEILING))
                        rental.remote_id = await self.cloud.start_job(
                            replace(machine, name=rental.name, timeout_hours=min(max(hours, 1), 168))
                        )
                    else:
                        rental.remote_id = await self.cloud.start_endpoint(replace(machine, name=rental.name))
                except Refused as error:
                    rental.error = error.code
                    self._close(session, rental, now, "failed")
                except CloudError:
                    pass
                await session.commit()
                return rental

    async def beat(self, now: datetime) -> None:
        """Ask about every rental that is not stopped, add up its cost and stop what should not run on."""
        if self._is_unchecked:
            await self.reconcile(now)
        await self._watch(now, ())

    async def stop_all(
        self, now: datetime, *, team_id: uuid.UUID | None = None, own_ai_ids: list[uuid.UUID] | None = None
    ) -> list[Rental]:
        """Stop the machines of a team or of some own AIs. Returns those Nebius has not confirmed as stopped;
        whoever wants to delete what they were rented for must refuse while the list is not empty."""
        if team_id is None and own_ai_ids is None:
            raise ValueError("Say whose machines to stop")
        wanted = [Rental.team_id == team_id] if team_id else []
        if own_ai_ids is not None:
            wanted.append(Rental.own_ai_id.in_(own_ai_ids))
        return await self._watch(now, tuple(wanted), stop_because="Asked")

    async def touch(self, now: datetime, rental_id: uuid.UUID) -> None:
        """An endpoint was asked a question, so it is not idle."""
        async with self.sessions() as session:
            rental = await session.get(Rental, rental_id)
            if rental is not None:
                rental.last_used_at = now
                await session.commit()

    async def reconcile(self, now: datetime) -> None:
        """Stop whatever of ours Nebius runs that the table does not say should run. Call at start-up; if it
        cannot finish then, `beat` tries again."""
        if self.cloud is None:
            return
        async with self._lock, self.sessions() as session:
            try:
                remotes = await self.cloud.list_ours()
            except CloudError:
                return
            unknown = 0
            for remote in remotes:
                # A job that ended has released its machine; an endpoint costs until it is gone.
                if remote.state == "stopped" or (remote.kind == "job" and remote.state in ("done", "failed")):
                    continue
                rental = await session.scalar(select(Rental).where(Rental.name == remote.name))
                if rental is None:
                    unknown += 1
                    if await self._stop(remote.kind, remote.remote_id):
                        record(session, "gpu_stopped", SYSTEM, machine=remote.kind, reason="Unknown")
                elif rental.stopped_at is not None:
                    # Reopened, so the beat keeps counting and trying until Nebius confirms.
                    rental.stopped_at, rental.state, rental.remote_id = None, "stopping", remote.remote_id
                    rental.used = {**rental.used, "stopped_because": "ClosedTooEarly"}
                    await self._stop(remote.kind, remote.remote_id)
            await session.commit()
            # With no row to watch it, an unknown machine is only forgotten once it is no longer listed.
            self._is_unchecked = unknown > 0

    async def _watch(self, now: datetime, wanted: tuple, stop_because: str | None = None) -> list[Rental]:
        async with self._lock, self.sessions() as session:
            query = select(Rental).where(Rental.stopped_at.is_(None), *wanted).order_by(Rental.created_at)
            rentals = (await session.scalars(query)).all()
            for rental in rentals:
                await self._check(session, rental, now, stop_because)
                # One commit each: a later failure must not lose what was learned about this one.
                await session.commit()
            return [rental for rental in rentals if rental.stopped_at is None]

    async def _check(
        self, session: AsyncSession, rental: Rental, now: datetime, stop_because: str | None
    ) -> None:
        rental.spent_usd = max(rental.spent_usd, _cost(rental, now))
        if stop_because:
            await self._ask_to_stop(session, rental, stop_because)
        remote = await self._ask(rental, now)
        if remote is not None:
            if remote.state == "stopped" or (rental.kind == "job" and remote.state in ("done", "failed")):
                if remote.state == "failed":
                    rental.error = remote.code or "Failed"
                final = "failed" if rental.error else remote.state
                self._close(session, rental, now, final)
                return
            if rental.state != "stopping":
                if remote.state == "running" and rental.state != "running":
                    # Nobody could ask before now, so the idle clock starts here.
                    rental.last_used_at = now
                rental.address = remote.address or rental.address
                if remote.state in ("starting", "running"):
                    rental.state = remote.state
        await self._ask_to_stop(session, rental, self._why_stop(rental, remote, now))

    def _why_stop(self, rental: Rental, remote: Remote | None, now: datetime) -> str | None:
        if rental.state == "stopping":
            return rental.used.get("stopped_because", "Asked")
        if _cost(rental, now + 2 * BEAT) > rental.limit_usd:
            return "LimitReached"
        if rental.kind != "endpoint":
            return None
        if remote is not None and remote.state in ("done", "failed"):
            rental.error = remote.code or "ContainerFailed"
            return "Ended"
        if now - _aware(rental.started_at) >= LONGEST_UP:
            return "UpTooLong"
        if rental.last_used_at and now - _aware(rental.last_used_at) >= IDLE:
            return "Idle"
        return None

    async def _ask_to_stop(self, session: AsyncSession, rental: Rental, reason: str | None) -> None:
        """Safe to repeat: the rental stays `stopping`, and costing, until Nebius confirms."""
        if reason is None:
            return
        if rental.state != "stopping":
            rental.state = "stopping"
            rental.used = {**rental.used, "stopped_because": reason}
            if reason == "LimitReached":
                _note(session, "gpu_limit_reached", rental, limit_usd=float(rental.limit_usd))
        if rental.remote_id:
            await self._stop(rental.kind, rental.remote_id)

    async def _stop(self, kind: str, remote_id: str) -> bool:
        """Whether Nebius took the request. When not, the next beat tries again."""
        if self.cloud is None:
            return False
        try:
            await (self.cloud.stop_job if kind == "job" else self.cloud.stop_endpoint)(remote_id)
        except CloudError:
            return False
        return True

    async def _ask(self, rental: Rental, now: datetime) -> Remote | None:
        """What Nebius says, or None when that is unknown."""
        if self.cloud is None:
            return None
        is_new = now - _aware(rental.started_at) < APPEARS_WITHIN
        try:
            if rental.remote_id is None:
                for remote in await self.cloud.list_ours():
                    if remote.name == rental.name:
                        rental.remote_id = remote.remote_id
                        return remote
                return None if is_new else Remote("stopped", "NeverStarted")
            ask = self.cloud.job_state if rental.kind == "job" else self.cloud.endpoint_state
            remote = await ask(rental.remote_id)
        except CloudError:
            return None
        if remote.code == "NotFound" and is_new and rental.state != "stopping":
            return None
        return remote

    def _close(self, session: AsyncSession, rental: Rental, now: datetime, state: str) -> None:
        never_ran = rental.remote_id is None and state == "failed"
        rental.spent_usd = Decimal(0) if never_ran else max(rental.spent_usd, _cost(rental, now))
        rental.state, rental.stopped_at = state, now
        _note(session, "gpu_stopped", rental, reason=rental.error or rental.used.get("stopped_because"))


def connect(settings: Settings, sessions: async_sessionmaker[AsyncSession]) -> Rentals:
    cloud = NebiusCloud(settings) if settings.is_nebius_connected else None
    return Rentals(sessions, cloud, Decimal(str(settings.gpu_spend_limit_usd)))
