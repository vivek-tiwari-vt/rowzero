"""The only code that starts a machine, and the watch over what the running ones cost.

Money rule: a rental that is not stopped reserves its whole approved limit, and its cost is counted from the
moment Nebius was asked, so every doubt is counted dear. Once Nebius says when a job ended, that time counts.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta
from decimal import ROUND_CEILING, ROUND_UP, Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.models.entities import Rental, Team, User
from app.schemas.own_ai import CannotRent
from app.services.access import SYSTEM, Viewer
from app.services.activity import record, utc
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

__all__ = [
    "Cloud",
    "CloudError",
    "EndpointSpec",
    "JobSpec",
    "Rentals",
    "connect",
    "holds_a_machine",
    "may_rent",
]

# The heartbeat calls `beat` at least this often. One beat asks a machine to stop and the next hears that it
# did, so stopping starts two beats before the limit would be passed.
BEAT = timedelta(seconds=60)
IDLE = timedelta(minutes=15)
LONGEST_UP = timedelta(hours=2)
# How long Nebius may take to show a machine it was just asked for.
APPEARS_WITHIN = timedelta(minutes=10)
LOCK_KEY = 0x524F575A
logger = logging.getLogger(__name__)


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


def _cost(rental: Rental, until: datetime) -> Decimal:
    seconds = Decimal(max((until - utc(rental.started_at)).total_seconds(), 0))
    return (rental.usd_per_hour * seconds / 3600).quantize(Decimal("0.0001"), rounding=ROUND_UP)


def _job_hours(limit_usd: Decimal, usd_per_hour: Decimal) -> int:
    """The time limit Nebius gets, for when this server is not there to stop the job."""
    return min(max(int((limit_usd / usd_per_hour).to_integral_value(ROUND_CEILING)), 1), 168)


def holds_a_machine(remote: Remote) -> bool:
    """A job that ended has released its machine; an endpoint costs until it is gone."""
    return remote.state != "stopped" and not (remote.kind == "job" and remote.state in ("done", "failed"))


async def _member(session: AsyncSession, user_id: str | None) -> Viewer:
    user = await session.get(User, uuid.UUID(user_id)) if user_id else None
    return Viewer("member", user=user) if user else SYSTEM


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
        self,
        sessions: async_sessionmaker[AsyncSession],
        cloud: Cloud | None,
        limit_usd: Decimal,
        installation: str,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """`installation` is part of every machine's name: only machines that carry it are touched here."""
        self.sessions = sessions
        self.cloud = cloud
        self.limit_usd = limit_usd
        self.prefix = f"{PREFIX}{installation}-"
        self._clock = clock
        self._lock = asyncio.Lock()
        # Machines without a row that are being stopped: name -> kind. One record line each, once gone.
        self._unknown: dict[str, str] = {}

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
        The secrets in `machine.secrets` are removed once the rental closes. When this raises, they are the
        caller's to remove.
        """
        kind = "job" if isinstance(machine, JobSpec) else "endpoint"
        called = self._clock()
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
                    name=f"{self.prefix}{kind}-{uuid.uuid4().hex[:12]}",
                    gpu=machine.gpu,
                    usd_per_hour=usd_per_hour,
                    limit_usd=limit_usd,
                    spent_usd=Decimal(0),
                    state="starting",
                    used={"secrets": list(machine.secrets.values()), "asked_by": str(viewer.user.id)},
                    started_at=now,
                )
                session.add(rental)
                await session.commit()

                try:
                    if isinstance(machine, JobSpec):
                        hours = _job_hours(limit_usd, usd_per_hour)
                        rental.remote_id = await self.cloud.start_job(
                            replace(machine, name=rental.name, timeout_hours=hours)
                        )
                    else:
                        rental.remote_id = await self.cloud.start_endpoint(replace(machine, name=rental.name))
                except Refused as error:
                    # Nothing was started, so the record says neither started nor stopped.
                    rental.error, rental.state, rental.stopped_at = error.code, "failed", now
                except CloudError:
                    pass
                answered = now + timedelta(seconds=self._clock() - called)
                rental.used = {**rental.used, "answered_at": answered.isoformat()}
                if rental.remote_id:
                    _note(session, "gpu_started", rental, viewer, limit_usd=float(limit_usd))
                await session.commit()
                return rental

    async def beat(self, now: datetime) -> None:
        """Compare what Nebius runs with the table, then ask about every rental that is not stopped, add up its
        cost and stop what should not run on."""
        await self.reconcile(now)
        await self._watch(now, ())

    async def stop_all(
        self,
        now: datetime,
        viewer: Viewer,
        *,
        team_id: uuid.UUID | None = None,
        own_ai_ids: list[uuid.UUID] | None = None,
        kind: str | None = None,
        model_ids: list[uuid.UUID] | None = None,
    ) -> list[Rental]:
        """Stop the machines of a team or of some own AIs, as `viewer` asked, or with `model_ids` only those
        rented for these models. Returns those Nebius has not
        confirmed as stopped; whoever wants to delete what they were rented for must refuse while the list is
        not empty."""
        if team_id is None and own_ai_ids is None:
            raise ValueError("Say whose machines to stop")
        wanted = [Rental.team_id == team_id] if team_id else []
        if own_ai_ids is not None:
            wanted.append(Rental.own_ai_id.in_(own_ai_ids))
        kinds = [Rental.kind == kind] if kind else []
        only = [] if model_ids is None else [Rental.own_model_id.in_(model_ids)]
        return await self._watch(now, (or_(*wanted), *kinds, *only), asked_by=viewer)

    async def touch(self, now: datetime, rental_id: uuid.UUID) -> None:
        """An endpoint was asked a question, so it is not idle."""
        async with self.sessions() as session:
            rental = await session.get(Rental, rental_id)
            if rental is not None:
                rental.last_used_at = now
                await session.commit()

    async def reconcile(self, now: datetime) -> None:
        """Stop whatever of ours Nebius runs that the table does not say should run. Call at start-up; every
        `beat` does it again, because a machine whose answer was lost may show up late."""
        if self.cloud is None:
            return
        async with self._lock, self.sessions() as session:
            try:
                remotes = await self.cloud.list_ours()
            except CloudError:
                return
            unknown = set()
            for remote in remotes:
                if not remote.name.startswith(self.prefix) or not holds_a_machine(remote):
                    continue
                rental = await session.scalar(select(Rental).where(Rental.name == remote.name))
                if rental is None:
                    unknown.add(remote.name)
                    if remote.name not in self._unknown:
                        logger.warning("Stopping %s, which has no row", remote.name)
                        self._unknown[remote.name] = remote.kind
                    await session.commit()  # no connection waits for Nebius
                    await self._stop(remote.kind, remote.remote_id)
                elif rental.stopped_at is not None:
                    # Reopened, so the beat keeps counting and trying until Nebius confirms.
                    was_never_seen = rental.remote_id is None
                    rental.stopped_at, rental.error = None, None
                    rental.state, rental.remote_id = "stopping", remote.remote_id
                    rental.used = {**rental.used, "stopped_because": "ClosedTooEarly"}
                    if was_never_seen:
                        _note(session, "gpu_started", rental, limit_usd=float(rental.limit_usd))
                    await session.commit()
                    await self._stop(remote.kind, remote.remote_id)
            for name in self._unknown.keys() - unknown:
                record(session, "gpu_stopped", SYSTEM, machine=self._unknown.pop(name), reason="Unknown")
            await session.commit()

    async def _watch(self, now: datetime, wanted: tuple, asked_by: Viewer | None = None) -> list[Rental]:
        async with self._lock, self.sessions() as session:
            query = select(Rental).where(Rental.stopped_at.is_(None), *wanted).order_by(Rental.created_at)
            rentals = (await session.scalars(query)).all()
            for rental in rentals:
                await self._check(session, rental, now, asked_by)
                # One commit each: a later failure must not lose what was learned about this one.
                await session.commit()
            await self._remove_secrets(session)
            return [rental for rental in rentals if rental.stopped_at is None]

    async def _remove_secrets(self, session: AsyncSession) -> None:
        """A closed rental's secrets are deleted at Nebius; what fails is tried again on the next beat."""
        if self.cloud is None:
            return
        closed = await session.scalars(select(Rental).where(Rental.stopped_at.is_not(None)))
        for rental in closed.all():
            secrets = rental.used.get("secrets", [])
            left = []
            await session.commit()  # no connection waits for Nebius
            for secret_id in secrets:
                try:
                    await self.cloud.remove_secret(secret_id)
                except CloudError:
                    left.append(secret_id)
            if left != secrets:
                rental.used = {**rental.used, "secrets": left}
                await session.commit()

    async def _check(
        self, session: AsyncSession, rental: Rental, now: datetime, asked_by: Viewer | None
    ) -> None:
        if asked_by:
            await self._ask_to_stop(session, rental, "Asked", asked_by)
        await session.commit()  # no connection waits for Nebius
        remote = await self._ask(session, rental, now)
        if rental.kind == "endpoint":
            # A question may have arrived while Nebius was being asked.
            await session.refresh(rental, ["last_used_at"])
        if remote is not None and not holds_a_machine(remote):
            # An end we did not ask for keeps Nebius's reason.
            if remote.state == "failed":
                rental.error = remote.code or "Failed"
            elif remote.state == "stopped" and rental.state != "stopping":
                rental.error = remote.code
            await self._close(session, rental, remote, now)
            return
        rental.spent_usd = max(rental.spent_usd, _cost(rental, now))
        if remote is not None and rental.state != "stopping":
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
        if now - utc(rental.started_at) >= LONGEST_UP:
            return "UpTooLong"
        if rental.last_used_at and now - utc(rental.last_used_at) >= IDLE:
            return "Idle"
        return None

    async def _ask_to_stop(
        self, session: AsyncSession, rental: Rental, reason: str | None, by: Viewer = SYSTEM
    ) -> None:
        """Safe to repeat: the rental stays `stopping`, and costing, until Nebius confirms."""
        if reason is None:
            return
        if rental.state != "stopping":
            rental.state = "stopping"
            rental.used = {**rental.used, "stopped_because": reason}
            if by.user:
                rental.used = {**rental.used, "stopped_by": str(by.user.id)}
            if reason == "LimitReached":
                _note(session, "gpu_limit_reached", rental, limit_usd=float(rental.limit_usd))
        if rental.remote_id:
            # Stored as stopping before Nebius is asked, and no connection waits for the answer.
            await session.commit()
            await self._stop(rental.kind, rental.remote_id)

    async def _stop(self, kind: str, remote_id: str) -> None:
        """When Nebius does not take the request, the next beat tries again."""
        if self.cloud is None:
            return
        try:
            await (self.cloud.stop_job if kind == "job" else self.cloud.stop_endpoint)(remote_id)
        except CloudError:
            logger.warning("Nebius did not take the request to stop a %s; trying again", kind)

    async def _ask(self, session: AsyncSession, rental: Rental, now: datetime) -> Remote | None:
        """What Nebius says, or None when that is unknown."""
        if self.cloud is None:
            return None
        answered = rental.used.get("answered_at")
        since = datetime.fromisoformat(answered) if answered else utc(rental.started_at)
        is_new = now - since < APPEARS_WITHIN
        try:
            if rental.remote_id is None:
                for remote in await self.cloud.list_ours():
                    if remote.name == rental.name:
                        rental.remote_id = remote.remote_id
                        starter = await _member(session, rental.used.get("asked_by"))
                        _note(session, "gpu_started", rental, starter, limit_usd=float(rental.limit_usd))
                        return remote
                return None if is_new else Remote("stopped", "NeverStarted")
            ask = self.cloud.job_state if rental.kind == "job" else self.cloud.endpoint_state
            remote = await ask(rental.remote_id)
        except CloudError:
            return None
        if remote.code == "NotFound" and is_new and rental.state != "stopping":
            return None
        return remote

    async def _close(self, session: AsyncSession, rental: Rental, remote: Remote, now: datetime) -> None:
        rental.state = "failed" if rental.error else remote.state
        rental.stopped_at = now
        if rental.remote_id is None:
            # Nebius never showed it. Should it appear after all, `reconcile` opens the row again.
            rental.spent_usd = Decimal(0)
            return
        until = now
        if rental.kind == "job":
            hours = timedelta(hours=_job_hours(rental.limit_usd, rental.usd_per_hour))
            until = remote.finished_at or min(now, utc(rental.started_at) + hours)
        # Replaces the running figure, which went on counting while nobody could ask.
        rental.spent_usd = _cost(rental, until)
        by = await _member(session, rental.used.get("stopped_by"))
        _note(
            session,
            "gpu_stopped",
            rental,
            by,
            reason=rental.error or rental.used.get("stopped_because"),
        )


def connect(settings: Settings, sessions: async_sessionmaker[AsyncSession]) -> Rentals:
    cloud = NebiusCloud(settings) if settings.is_nebius_connected else None
    limit = Decimal(str(settings.gpu_spend_limit_usd))
    return Rentals(sessions, cloud, limit, settings.nebius_installation)
