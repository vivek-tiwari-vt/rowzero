import asyncio
import importlib.util
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from hypothesis import HealthCheck, given
from hypothesis import settings as hypothesis_settings
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, invariant, rule
from pydantic import SecretStr
from sqlalchemy import select

from app.config import REPO_ROOT, Settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import Activity, Rental, Team, User
from app.services.access import GUEST, Viewer
from app.services.own_ai.rentals import BEAT, EndpointSpec, JobSpec, Rentals, connect, may_rent
from app.services.workspaces import Rejected
from tests.fakes import FakeCloud

T0 = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
PRICE = Decimal("1.56")
JOB = JobSpec(gpu="l40s", run="r1", disk_gb=100)
ENDPOINT = EndpointSpec(
    gpu="l40s", run="r1", disk_gb=100, base="org/model", revision="abc", token=SecretStr("t")
)
AI = [uuid.UUID(int=1), uuid.UUID(int=2)]


class World:
    """A database, a fake Nebius and a team that may rent."""

    def __init__(self, limit: str = "100") -> None:
        self.cloud = FakeCloud()
        self.now = T0
        self.limit = Decimal(limit)

    async def open(self) -> "World":
        self.engine = make_engine("sqlite+aiosqlite:///:memory:")
        await init_db(self.engine)
        self.sessions = make_sessions(self.engine)
        async with self.sessions() as session:
            team = Team(name="Acme", can_rent=True)
            session.add(team)
            await session.commit()
        user = User(id=uuid.uuid4(), team_id=team.id, role="admin")
        self.viewer = Viewer("member", user=user, team=team)
        self.rentals = Rentals(self.sessions, self.cloud, self.limit)
        return self

    async def start(self, machine=JOB, limit: str = "2", own_ai: int = 0) -> Rental:
        return await self.rentals.start(
            self.now,
            self.viewer,
            own_ai_id=AI[own_ai],
            own_ai_name="Sorter",
            own_model_id=None,
            machine=machine,
            usd_per_hour=PRICE,
            limit_usd=Decimal(limit),
        )

    async def beat(self, after: timedelta = BEAT) -> None:
        self.now += after
        await self.rentals.beat(self.now)

    async def all(self) -> list[Rental]:
        async with self.sessions() as session:
            return list((await session.scalars(select(Rental))).all())

    async def one(self) -> Rental:
        [rental] = await self.all()
        return rental

    async def lines(self) -> list[tuple[str, str | None]]:
        async with self.sessions() as session:
            rows = (await session.scalars(select(Activity).order_by(Activity.created_at))).all()
        return [(line.kind, line.details.get("reason")) for line in rows]


@pytest.fixture
async def world() -> AsyncIterator[World]:
    made = await World().open()
    yield made
    await made.engine.dispose()


@given(
    kind=st.sampled_from(["system", "guest", "member"]),
    role=st.sampled_from(["admin", "approver", "viewer"]),
    can_rent=st.booleans(),
    is_demo=st.booleans(),
    is_connected=st.booleans(),
    limit=st.decimals(0, 100, places=2),
    committed=st.decimals(0, 100, places=2),
    ask=st.decimals(0, 100, places=2),
    is_running=st.booleans(),
)
def test_may_rent_allows_only_when_every_part_of_the_money_rule_holds(
    kind, role, can_rent, is_demo, is_connected, limit, committed, ask, is_running
) -> None:
    team = Team(name="t", can_rent=can_rent, is_demo=is_demo)
    viewer = Viewer(kind, user=User(role=role), team=team) if kind == "member" else Viewer(kind)
    reason = may_rent(
        viewer,
        is_connected=is_connected,
        limit_usd=limit,
        committed_usd=committed,
        ask_usd=ask,
        is_running=is_running,
    )
    allowed = (
        is_connected
        and kind == "member"
        and can_rent
        and not is_demo
        and role == "admin"
        and 0 < ask <= limit - committed
        and not is_running
    )
    assert (reason is None) == allowed
    if not is_connected:
        assert reason == "not_connected"


async def test_a_job_that_passes_its_limit_is_stopped_before_it_does(world: World) -> None:
    await world.start(limit="0.20")
    while (await world.one()).stopped_at is None:
        await world.beat()
    rental = await world.one()
    assert rental.state == "stopped" and rental.spent_usd <= Decimal("0.20")
    assert world.cloud.live() == []
    assert await world.lines() == [
        ("gpu_started", None),
        ("gpu_limit_reached", None),
        ("gpu_stopped", "LimitReached"),
    ]


async def test_an_unanswered_request_never_marks_a_machine_as_stopped(world: World) -> None:
    await world.start(limit="0.20")
    world.cloud.is_down = True
    for _ in range(20):
        await world.beat()
    rental = await world.one()
    assert rental.stopped_at is None and rental.spent_usd > Decimal("0.20")
    assert world.cloud.stops_asked > 5 and len(world.cloud.live()) == 1
    world.cloud.is_down = False
    await world.beat()
    await world.beat()
    assert (await world.one()).state == "stopped"
    assert world.cloud.live() == []


async def test_a_lost_answer_is_found_by_name_and_counted(world: World) -> None:
    world.cloud.lose_answer = True
    assert (await world.start()).remote_id is None
    await world.beat()
    rental = await world.one()
    assert rental.remote_id in world.cloud.machines and rental.spent_usd > 0


async def test_a_request_that_never_arrived_is_closed_after_a_while(world: World) -> None:
    world.cloud.lose_answer = True
    await world.start()
    world.cloud.machines.clear()
    await world.beat()
    assert (await world.one()).stopped_at is None
    await world.beat(timedelta(minutes=10))
    assert (await world.one()).stopped_at is not None


async def test_refused_for_capacity_costs_nothing(world: World) -> None:
    world.cloud.refuse = "NotEnoughResources"
    rental = await world.start()
    assert (rental.state, rental.error, rental.spent_usd) == ("failed", "NotEnoughResources", 0)


async def test_a_job_that_fails_in_the_container_keeps_nebius_code(world: World) -> None:
    await world.start()
    [machine] = world.cloud.machines.values()
    machine.state, machine.code = "failed", "ContainerFailed"
    await world.beat()
    rental = await world.one()
    assert (rental.state, rental.error) == ("failed", "ContainerFailed") and rental.stopped_at


async def test_an_ended_endpoint_is_deleted_before_it_counts_as_stopped(world: World) -> None:
    await world.start(ENDPOINT)
    [machine] = world.cloud.machines.values()
    machine.state, machine.code = "failed", "ContainerFailed"
    await world.beat()
    assert (await world.one()).stopped_at is None and machine.is_deleted
    await world.beat()
    rental = await world.one()
    assert (rental.state, rental.error) == ("failed", "ContainerFailed")


async def test_an_endpoint_sleeps_after_fifteen_quiet_minutes_and_after_two_hours(world: World) -> None:
    rental = await world.start(ENDPOINT, limit="50")
    [machine] = world.cloud.machines.values()
    machine.state = "running"
    await world.beat(timedelta(minutes=30))
    assert (await world.one()).address == "203.0.113.7:8000"
    for _ in range(8):
        await world.rentals.touch(world.now, rental.id)
        await world.beat(timedelta(minutes=10))
    assert (await world.one()).state == "running"
    await world.rentals.touch(world.now, rental.id)
    await world.beat(timedelta(minutes=11))
    assert (await world.one()).used["stopped_because"] == "UpTooLong"
    await world.beat()

    await world.start(ENDPOINT, limit="1")
    world.cloud.machines["endpoint-1"].state = "running"
    await world.beat()
    await world.beat(timedelta(minutes=14))
    assert (await world.all())[-1].stopped_at is None
    await world.beat()
    await world.beat()
    assert ("gpu_stopped", "Idle") in await world.lines()


async def test_two_starts_at_once_give_one_machine(world: World) -> None:
    world.cloud.delay_s = 0.05
    results = await asyncio.gather(world.start(), world.start(), return_exceptions=True)
    assert [str(r) for r in results if isinstance(r, Rejected)] == ["already_running"]
    assert len(world.cloud.live()) == 1


async def test_who_may_not_rent_is_told_why_and_nothing_starts(world: World) -> None:
    allowed, world.viewer = world.viewer, GUEST
    with pytest.raises(Rejected, match="sign_in"):
        await world.start()
    world.viewer = allowed
    # Permission is read from the database, not from the object the request holds.
    async with world.sessions() as session:
        (await session.get(Team, allowed.team.id)).can_rent = False
        await session.commit()
    with pytest.raises(Rejected, match="team_not_allowed"):
        await world.start()
    assert world.cloud.machines == {} and await world.all() == []


async def test_stop_all_reports_what_is_not_yet_confirmed(world: World) -> None:
    await world.start()
    await world.start(ENDPOINT)
    world.cloud.is_down = True
    assert len(await world.rentals.stop_all(world.now, own_ai_ids=[AI[0]])) == 2
    world.cloud.is_down = False
    assert await world.rentals.stop_all(world.now, team_id=world.viewer.team.id) == []
    assert world.cloud.live() == []


async def test_reconcile_stops_what_the_table_does_not_expect(world: World) -> None:
    await world.start()
    await world.start(ENDPOINT)
    async with world.sessions() as session:
        closed = await session.scalar(select(Rental).where(Rental.kind == "job"))
        closed.state, closed.stopped_at = "stopped", world.now
        await session.commit()
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-job-unknown"))
    await world.rentals.reconcile(world.now)
    assert [m.kind for m in world.cloud.live()] == ["endpoint"]
    assert ("gpu_stopped", "Unknown") in await world.lines()
    await world.beat()
    assert [r.stopped_at is None for r in await world.all() if r.kind == "job"] == [False]


async def test_an_unknown_machine_is_retried_until_it_is_really_stopped(world: World) -> None:
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-job-unknown"))
    world.cloud.stops_fail = True
    await world.rentals.reconcile(world.now)
    await world.beat()
    assert world.cloud.live() and await world.lines() == []
    world.cloud.stops_fail = False
    await world.beat()
    assert world.cloud.live() == [] and await world.lines() == [("gpu_stopped", "Unknown")]


async def test_a_start_up_listing_that_failed_is_tried_again(world: World) -> None:
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-job-unknown"))
    world.cloud.is_down = True
    await world.rentals.reconcile(world.now)
    world.cloud.is_down = False
    await world.beat()
    assert world.cloud.live() == []


async def test_a_slow_cancel_costs_no_more_than_the_time_it_takes(world: World) -> None:
    world.cloud.cancel_takes = 5
    await world.start(limit="0.20")
    while (await world.one()).stopped_at is None:
        await world.beat()
    rental = await world.one()
    assert world.cloud.live() == []
    assert Decimal("0.20") < rental.spent_usd <= Decimal("0.20") + PRICE * 5 * 60 / 3600


async def test_nebius_is_told_to_end_the_job_itself(world: World) -> None:
    await world.start(limit="4")
    assert next(iter(world.cloud.machines.values())).spec.timeout_hours == 3


def test_without_settings_nothing_is_connected() -> None:
    config = Settings(_env_file=None, nebius_project_id="p")
    assert connect(config, None).cloud is None
    assert "NEBIUS_PROJECT_ID" not in config.nebius_missing and "NEBIUS_REGION" in config.nebius_missing


def script(name: str):
    spec = importlib.util.spec_from_file_location(name, REPO_ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


async def test_only_a_real_team_can_be_allowed_to_rent(world: World) -> None:
    allow = script("allow_renting").allow
    async with world.sessions() as session:
        sample, real = Team(name="Sample", is_demo=True), Team(name="Real")
        session.add_all([sample, real])
        await session.commit()
        for refused in (str(sample.id), str(uuid.uuid4()), "nonsense"):
            with pytest.raises(SystemExit):
                await allow(session, refused)
        assert await allow(session, str(real.id)) == "Real"
        assert (real.can_rent, sample.can_rent) == (True, False)


def test_the_smoke_run_names_missing_settings_and_shows_no_value() -> None:
    config = Settings(_env_file=None, nebius_project_id="project-secret", nebius_s3_secret="s3-secret")
    missing = ", ".join(script("smoke_train").missing_settings(config))
    assert "NEBIUS_REGION" in missing and "GPU_SPEND_LIMIT_USD" in missing
    assert "secret" not in missing.lower().replace("nebius_s3_secret", "")


class Money(RuleBasedStateMachine):
    """Any order of starts, beats, outages, lost answers, restarts and stops."""

    def __init__(self) -> None:
        super().__init__()
        self.loop = asyncio.new_event_loop()
        self.world = self.run(World(limit="3").open())
        # Per rental, the time it could not be asked or stopped.
        self.outage: dict[str, timedelta] = {}
        self.orphans: set[str] = set()

    def run(self, work):
        return self.loop.run_until_complete(work)

    def teardown(self) -> None:
        self.run(self.world.engine.dispose())
        self.loop.close()

    @rule(
        machine=st.sampled_from([JOB, ENDPOINT]),
        limit=st.sampled_from(["0.20", "1", "2.50"]),
        own_ai=st.integers(0, 1),
        how=st.sampled_from(["fine", "fine", "lost", "refused", "twice"]),
    )
    def start(self, machine, limit, own_ai, how) -> None:
        cloud = self.world.cloud
        cloud.lose_answer = how == "lost"
        cloud.refuse = "NotEnoughResources" if how == "refused" else None

        async def go() -> None:
            count = 2 if how == "twice" else 1
            results = await asyncio.gather(
                *(self.world.start(machine, limit, own_ai) for _ in range(count)), return_exceptions=True
            )
            assert all(isinstance(r, (Rental, Rejected)) for r in results), results
            assert count == 1 or sum(isinstance(r, Rental) for r in results) <= 1

        self.run(go())

    @rule(beats=st.integers(1, 40))
    def time_passes(self, beats) -> None:
        for _ in range(beats):
            if self.world.cloud.is_down or self.world.cloud.stops_fail:
                # Open rows, not live machines: one that ended unseen is counted until we hear of it.
                for r in self.run(self.world.all()):
                    if r.stopped_at is None:
                        self.outage[r.name] = self.outage.get(r.name, timedelta()) + BEAT
            self.run(self.world.beat())

    @rule(is_down=st.booleans(), stops_fail=st.booleans())
    def outage_starts_or_ends(self, is_down, stops_fail) -> None:
        self.world.cloud.is_down, self.world.cloud.stops_fail = is_down, stops_fail

    @rule()
    def a_machine_nobody_knows_is_there_at_a_restart(self) -> None:
        name = f"rowzero-job-orphan-{len(self.orphans)}"
        self.orphans.add(name)
        cloud = self.world.cloud
        cloud.lose_answer, cloud.refuse = False, None
        self.run(cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name=name)))
        self.restart()

    @rule()
    def nebius_recovers(self) -> None:
        self.world.cloud.is_down = self.world.cloud.stops_fail = False
        self.run(self.world.beat())
        assert not self.orphans & {m.name for m in self.world.cloud.live()}

    @rule(state=st.sampled_from(["running", "done", "failed"]))
    def a_machine_moves_on(self, state) -> None:
        for machine in self.world.cloud.live()[:1]:
            machine.state = state

    @rule()
    def restart(self) -> None:
        self.world.rentals = Rentals(self.world.sessions, self.world.cloud, self.world.limit)
        self.run(self.world.rentals.reconcile(self.world.now))

    @rule()
    def stop_everything(self) -> None:
        self.run(self.world.rentals.stop_all(self.world.now, team_id=self.world.viewer.team.id))

    @invariant()
    def no_machine_without_an_open_row(self) -> None:
        open_names = {r.name for r in self.run(self.world.all()) if r.stopped_at is None}
        assert {m.name for m in self.world.cloud.live()} - self.orphans <= open_names

    @invariant()
    def never_over_the_limit_except_while_a_machine_cannot_be_stopped(self) -> None:
        rentals = self.run(self.world.all())
        allowed = Decimal(0)
        for r in rentals:
            # It runs on until the first beat that gets through, and the next one confirms.
            late = self.outage.get(r.name)
            extra = PRICE * Decimal((late + 2 * BEAT).total_seconds()) / 3600 if late else Decimal(0)
            assert r.spent_usd <= r.limit_usd + extra, (r.state, r.spent_usd, r.limit_usd)
            allowed += extra
        assert sum(r.spent_usd for r in rentals) <= self.world.limit + allowed


TestMoney = Money.TestCase
TestMoney.settings = hypothesis_settings(
    max_examples=80, stateful_step_count=30, deadline=None, suppress_health_check=list(HealthCheck)
)
