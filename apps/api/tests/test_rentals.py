import asyncio
import importlib.util
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import get_args

import httpx
import pytest
from fakes import FakeCloud
from hypothesis import HealthCheck, given
from hypothesis import settings as hypothesis_settings
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, invariant, rule
from pydantic import SecretStr
from sqlalchemy import select

from app.config import REPO_ROOT, Settings
from app.db import init_db, make_engine, make_sessions
from app.models.entities import Activity, Rental, Team, User
from app.schemas.own_ai import CannotRent
from app.services.access import GUEST, Viewer
from app.services.own_ai.bucket import Bucket
from app.services.own_ai.rentals import BEAT, EndpointSpec, JobSpec, Rentals, connect, may_rent
from app.services.workspaces import Rejected
from tests.test_nebius_cloud import FakeS3

T0 = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
PRICE = Decimal("1.56")
JOB = JobSpec(gpu="l40s", run="r1", disk_gb=100)
ENDPOINT = EndpointSpec(
    gpu="l40s", run="r1", disk_gb=100, base="org/model", revision="abc", token=SecretStr("t")
)
AI = [uuid.UUID(int=1), uuid.UUID(int=2)]
PERSON = {"email": "admin@example.test", "name": "Admin"}


class World:
    """A database, a fake Nebius and a team that may rent."""

    def __init__(self, limit: str = "100") -> None:
        self.now = T0
        self.cloud = FakeCloud(clock=lambda: self.now)
        self.seconds = 0.0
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
        self.rentals = self.restarted()
        return self

    def restarted(self) -> Rentals:
        return Rentals(self.sessions, self.cloud, self.limit, "test", clock=lambda: self.seconds)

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
    is_member = kind == "member"
    failed = {
        "not_connected": not is_connected,
        "no_limit_set": limit <= 0,
        "sign_in": not is_member,
        "team_not_allowed": is_member and (not can_rent or is_demo),
        "not_allowed": is_member and role != "admin",
        "over_limit": not 0 < ask <= limit - committed,
        "already_running": is_running,
    }
    assert reason == next((word for word in get_args(CannotRent) if failed[word]), None)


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
    rental = await world.one()
    assert (rental.state, rental.error, rental.spent_usd) == ("failed", "NeverStarted", 0)
    assert await world.lines() == []


async def test_refused_for_capacity_costs_nothing(world: World) -> None:
    world.cloud.refuse = "NotEnoughResources"
    rental = await world.start()
    assert (rental.state, rental.error, rental.spent_usd) == ("failed", "NotEnoughResources", 0)
    assert await world.lines() == []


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
    assert (await world.one()).address == "https://endpoint.nebius.cloud"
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
    assert len(await world.rentals.stop_all(world.now, world.viewer, own_ai_ids=[AI[0]])) == 2
    world.cloud.is_down = False
    assert await world.rentals.stop_all(world.now, world.viewer, team_id=world.viewer.team.id) == []
    assert world.cloud.live() == []


async def test_reconcile_stops_what_the_table_does_not_expect(world: World) -> None:
    await world.start()
    await world.start(ENDPOINT)
    async with world.sessions() as session:
        closed = await session.scalar(select(Rental).where(Rental.kind == "job"))
        closed.state, closed.stopped_at = "stopped", world.now
        await session.commit()
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-test-job-unknown"))
    await world.rentals.reconcile(world.now)
    assert [m.kind for m in world.cloud.live()] == ["endpoint"]
    await world.beat()
    assert ("gpu_stopped", "Unknown") in await world.lines()
    assert [r.stopped_at is None for r in await world.all() if r.kind == "job"] == [False]


async def test_an_unknown_machine_is_retried_until_it_is_really_stopped(world: World) -> None:
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-test-job-unknown"))
    world.cloud.stops_fail = True
    await world.rentals.reconcile(world.now)
    await world.beat()
    assert world.cloud.live() and await world.lines() == []
    world.cloud.stops_fail = False
    world.cloud.cancel_takes = 5
    for _ in range(5):
        await world.beat()
    assert world.cloud.live() and await world.lines() == []
    for _ in range(5):
        await world.beat()
    assert world.cloud.live() == [] and await world.lines() == [("gpu_stopped", "Unknown")]


async def test_a_start_up_listing_that_failed_is_tried_again(world: World) -> None:
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-test-job-unknown"))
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


@pytest.mark.parametrize("has_finish_times", [True, False])
async def test_a_job_that_ended_while_we_were_away_costs_only_until_it_ended(
    world: World, has_finish_times: bool
) -> None:
    world.cloud.has_finish_times = has_finish_times
    await world.start()
    await world.beat()
    [machine] = world.cloud.machines.values()
    machine.state = "done"
    world.now += timedelta(hours=12)
    world.rentals = world.restarted()
    await world.beat()
    rental = await world.one()
    # Without a finish time, Nebius's own two-hour limit is the most it can have cost.
    most = Decimal("0.026") if has_finish_times else 2 * PRICE
    assert rental.state == "done" and 0 < rental.spent_usd <= most


async def test_spent_money_stays_counted_against_the_owners_limit(world: World) -> None:
    world.limit = Decimal(3)
    world.rentals = world.restarted()
    await world.start(limit="2.50")
    while (await world.one()).stopped_at is None:
        await world.beat()
    with pytest.raises(Rejected, match="over_limit"):
        await world.start(limit="2.50")


async def test_the_row_is_stored_before_nebius_is_asked(world: World) -> None:
    world.cloud.crash = True
    with pytest.raises(RuntimeError):
        await world.start()
    world.cloud.crash = False
    world.rentals = world.restarted()
    await world.beat()
    rental = await world.one()
    assert rental.remote_id in world.cloud.machines
    assert await world.lines() == [("gpu_started", None)]


async def test_a_machine_that_shows_up_after_it_was_given_up_is_stopped(world: World) -> None:
    await world.beat()
    world.cloud.lose_answer = True
    await world.start(ENDPOINT)
    late = world.cloud.machines.pop("endpoint-0")
    await world.beat(timedelta(minutes=11))
    assert (await world.one()).stopped_at is not None
    world.cloud.machines["endpoint-0"] = late
    await world.beat(timedelta(hours=1))
    await world.beat()
    rental = await world.one()
    assert world.cloud.live() == [] and rental.state == "stopped" and rental.spent_usd > PRICE


async def test_the_wait_for_a_lost_machine_starts_when_the_request_returned(world: World) -> None:
    world.cloud.lose_answer = True
    original = world.cloud.start_job

    async def slow(spec: JobSpec) -> str:
        world.seconds += 14 * 60
        return await original(spec)

    world.cloud.start_job = slow
    await world.start()
    world.cloud.machines.clear()
    await world.beat(timedelta(minutes=20))
    assert (await world.one()).stopped_at is None
    await world.beat(timedelta(minutes=5))
    assert (await world.one()).stopped_at is not None


async def test_an_end_nobody_asked_for_keeps_its_reason(world: World) -> None:
    await world.start()
    await world.beat(timedelta(minutes=12))
    next(iter(world.cloud.machines.values())).is_deleted = True
    await world.beat()
    rental = await world.one()
    assert (rental.state, rental.error) == ("failed", "NotFound")
    assert (await world.lines())[-1] == ("gpu_stopped", "NotFound")


async def test_the_record_says_who_stopped_a_machine(world: World) -> None:
    world.cloud.cancel_takes = 1
    async with world.sessions() as session:
        session.add(User(id=world.viewer.user.id, team_id=world.viewer.team.id, role="admin", **PERSON))
        await session.commit()
    await world.start()
    assert await world.rentals.stop_all(world.now, world.viewer, team_id=world.viewer.team.id)
    await world.beat()
    async with world.sessions() as session:
        line = await session.scalar(select(Activity).where(Activity.kind == "gpu_stopped"))
    assert (line.actor_kind, line.user_id) == ("member", world.viewer.user.id)


async def test_a_question_that_arrives_during_a_beat_keeps_the_endpoint_awake(world: World) -> None:
    rental = await world.start(ENDPOINT, limit="50")
    next(iter(world.cloud.machines.values())).state = "running"
    await world.beat()

    async def asked(_: str) -> None:
        await world.rentals.touch(world.now, rental.id)

    world.cloud.on_state = asked
    await world.beat(timedelta(minutes=16))
    assert (await world.one()).state == "running"


async def test_secrets_are_deleted_when_the_rental_closes_even_after_a_restart(world: World) -> None:
    secret = await world.cloud.add_secret("hf-1", "HF_TOKEN", SecretStr("x"))
    await world.start(JobSpec(gpu="l40s", run="r", disk_gb=1, secrets={"HF_TOKEN": secret}))
    await world.beat()
    assert world.cloud.secrets
    world.cloud.secrets_stuck = True
    next(iter(world.cloud.machines.values())).state = "done"
    await world.beat()
    assert world.cloud.secrets and (await world.one()).stopped_at
    world.cloud.secrets_stuck = False
    world.rentals = world.restarted()
    await world.beat()
    assert world.cloud.secrets == {}


async def test_another_installations_machines_are_left_alone(world: World) -> None:
    await world.start(ENDPOINT)
    other = await World().open()
    other.cloud = world.cloud
    other.rentals = Rentals(other.sessions, world.cloud, other.limit, "laptop")
    await other.beat()
    assert len(world.cloud.live()) == 1
    await other.engine.dispose()


def smoke_world(world: World):
    """The smoke script against the fakes: the job finishes at once and the endpoint runs when asked."""
    smoke = script("smoke_train")
    s3 = FakeS3()

    async def move_on(remote_id: str) -> None:
        machine = world.cloud.machines[remote_id]
        if not machine.holds_a_machine() or machine.state == "running":
            return
        if machine.kind == "endpoint":
            machine.state = "running"
            return
        answers = "".join(f'{{"id": "{kind}{i}", "answer": "billing"}}\n' for kind in "te" for i in range(8))
        for name in ("answers_before.jsonl", "answers_after.jsonl", "done.json"):
            s3.files[f"runs/{machine.spec.run}/out/{name}"] = answers.encode()
        machine.state = "done"

    def answer(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {"content": "billing"}}]})

    world.cloud.on_state = move_on
    world.now = datetime.now(UTC)
    http = httpx.AsyncClient(transport=httpx.MockTransport(answer))
    return smoke, smoke.smoke(world.rentals, Bucket(s3, "b"), world.viewer, http, 0)


async def test_the_smoke_run_asks_an_endpoint_and_leaves_nothing_running(world: World, capsys) -> None:
    _, run = smoke_world(world)
    await run
    assert "16 of 16 answered as the training job did" in capsys.readouterr().out
    assert [m.kind for m in world.cloud.machines.values()] == ["job", "endpoint"]
    assert world.cloud.live() == [] and all(r.stopped_at for r in await world.all())


async def test_an_interrupted_smoke_run_leaves_nothing_running(world: World) -> None:
    world.cloud.delay_s = 5
    _, run = smoke_world(world)
    asked = asyncio.Event()
    original = world.cloud.start_job

    async def start_job(spec: JobSpec) -> str:
        asked.set()
        return await original(spec)

    world.cloud.start_job = start_job
    task = asyncio.create_task(run)
    await asked.wait()
    # One turn, so the fake has made the machine and is holding back its answer.
    await asyncio.sleep(0)
    assert world.cloud.live()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert world.cloud.live() == [] and (await world.one()).stopped_at


async def test_the_smoke_run_stops_nothing_it_does_not_know(world: World) -> None:
    _, run = smoke_world(world)
    await world.cloud.start_job(JobSpec(gpu="l40s", run="x", disk_gb=1, name="rowzero-test-job-theirs"))
    with pytest.raises(SystemExit, match="rowzero-test-job-theirs"):
        await run
    assert len(world.cloud.live()) == 1 and world.cloud.stops_asked == 0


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
        name = f"rowzero-test-job-orphan-{len(self.orphans)}"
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
        self.world.rentals = self.world.restarted()
        self.run(self.world.rentals.reconcile(self.world.now))

    @rule()
    def stop_everything(self) -> None:
        viewer = self.world.viewer
        self.run(self.world.rentals.stop_all(self.world.now, viewer, team_id=viewer.team.id))

    @invariant()
    def no_machine_without_an_open_row(self) -> None:
        open_names = {r.name for r in self.run(self.world.all()) if r.stopped_at is None}
        assert {m.name for m in self.world.cloud.live()} - self.orphans <= open_names

    @invariant()
    def never_over_the_limit_except_while_a_machine_cannot_be_stopped(self) -> None:
        """Judged by what Nebius would bill: the fake's machine time, not the code's own count."""
        rows = {r.name: r for r in self.run(self.world.all())}
        one_beat = PRICE * Decimal(BEAT.total_seconds()) / 3600
        billed, allowed = Decimal(0), Decimal(0)
        for m in self.world.cloud.machines.values():
            if m.name in self.orphans:
                continue
            r = rows[m.name]
            real = PRICE * Decimal(((m.ended or self.world.now) - m.started).total_seconds()) / 3600
            # It runs on until the first beat that gets through, and the next one confirms.
            late = self.outage.get(r.name)
            extra = PRICE * Decimal((late + 2 * BEAT).total_seconds()) / 3600 if late else Decimal(0)
            assert real <= r.limit_usd + extra + one_beat, (r.state, real, r.limit_usd)
            if r.stopped_at:
                assert r.spent_usd >= real - Decimal("0.0001"), (r.state, r.spent_usd, real)
            billed += real
            allowed += extra
        assert billed <= self.world.limit + allowed + one_beat


TestMoney = Money.TestCase
TestMoney.settings = hypothesis_settings(
    max_examples=80, stateful_step_count=30, deadline=None, suppress_health_check=list(HealthCheck)
)
