"""What keeps a shared demo usable for weeks: a replay that never ends, and a week that stays this week."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.models.entities import (
    Activity,
    AutomationRule,
    DemoSeed,
    Span,
    StreamDecision,
    WorkflowRun,
    Workspace,
    WorkspaceRow,
)
from app.schemas.seed import SeedTemplate
from app.services import replay_rows
from app.services.access import GUEST
from app.services.activity import record, utc
from app.services.restore import seeded_state
from app.services.sample_week import keep_week
from app.services.stream_manager import StreamManager
from app.services.tracing import recorder
from conftest import Api

V1 = "/api/v1"
SHOP = "supply_chain_tariff"
OTHER = "fintech_checkout"


async def business(session, slug: str = SHOP) -> Workspace:
    return await session.scalar(select(Workspace).where(Workspace.slug == slug))


async def rows_of(api: Api, slug: str = SHOP) -> list[WorkspaceRow]:
    async with api.app.state.sessions() as session:
        mine = (await business(session, slug)).id
        query = select(WorkspaceRow).where(WorkspaceRow.workspace_id == mine, WorkspaceRow.split == "stream")
        return list(await session.scalars(query.order_by(WorkspaceRow.position)))


def jump(api: Api, position: int) -> None:
    stream = api.app.state.streams.stream(SHOP)
    stream.position, stream.restored = position, True


async def test_the_replay_of_a_demo_goes_on_round_after_round(api: Api) -> None:
    streams = api.app.state.streams
    jump(api, 199)
    assert (await streams.step(SHOP)).external_row_id == "SHP-S200"
    # The next round is there at once: a paused demo never reads as finished.
    state = await streams.state(SHOP)
    assert (state.position, state.total) == (200, 400)
    assert (await streams.step(SHOP)).external_row_id == "SHP-S201"
    rows = await rows_of(api)
    first, again = rows[0], rows[200]
    assert len(rows) == 400 and again.masked_payload == first.masked_payload | {"shipment_id": "SHP-S201"}
    assert not any(row.is_zero_day for row in rows[200:])
    assert (again.ground_truth_label, again.ground_truth_amount) == (
        first.ground_truth_label,
        first.ground_truth_amount,
    )

    # After a restart the position is worked out from what is stored.
    restarted = StreamManager(streams.sessions, streams.gpu, streams.sender, 500, streams.originals)
    state = await restarted.state(SHOP)
    assert (state.position, state.total) == (201, 400)
    assert (await restarted.step(SHOP)).external_row_id == "SHP-S202"

    jump(api, 399)
    assert [(await streams.step(SHOP)).external_row_id for _ in range(2)] == ["SHP-S400", "SHP-S401"]
    assert (await streams.state(SHOP)).total == 600

    assert (
        await api.client.post(f"{V1}/workspaces/{SHOP}/stream/control", json={"action": "reset"})
    ).is_success
    assert len(await rows_of(api)) == 200
    assert (await streams.step(SHOP)).external_row_id == "SHP-S001"


async def test_an_uploaded_business_still_reaches_its_end(api: Api) -> None:
    async with api.app.state.sessions() as session:
        (await business(session)).industry_template = None
        await session.commit()
    jump(api, 199)
    assert await api.app.state.streams.step(SHOP) is not None
    assert await api.app.state.streams.step(SHOP) is None
    assert len(await rows_of(api)) == 200


async def test_above_the_limit_the_oldest_orders_from_before_the_week_go(api: Api, monkeypatch) -> None:
    monkeypatch.setattr(replay_rows, "MAX_ROWS", 398)
    streams = api.app.state.streams
    old = await streams.step(SHOP)
    jump(api, 198)
    repeated = await streams.step(SHOP)

    async def backdate(*found) -> None:
        async with api.app.state.sessions() as session:
            for one in found:
                (await session.get(StreamDecision, one.id)).created_at = datetime.now(UTC) - timedelta(days=8)
            await session.commit()

    async def names() -> set[str]:
        async with api.app.state.sessions() as session:
            return set(await session.scalars(select(StreamDecision.external_row_id)))

    await backdate(old, repeated)
    jump(api, 199)
    await streams.step(SHOP)
    added = await streams.step(SHOP)
    assert await names() == {"SHP-S200", "SHP-S201"}
    # The template's own rows stay, so the replay can start again; an added row goes with its order.
    assert len(await rows_of(api)) == 400
    await backdate(added)
    jump(api, 399)
    await streams.step(SHOP)
    await streams.step(SHOP)
    assert await names() == {"SHP-S200", "SHP-S400", "SHP-S401"}
    assert len(await rows_of(api)) == 599


async def seeded_demo(api: Api, templates: list[SeedTemplate], slug: str = SHOP) -> list[uuid.UUID]:
    """A few checked orders, stored as what a seed left: the newest first in the list's end."""
    rows = next(t for t in templates if t.slug == slug).stream[:4]
    made = await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": rows})
    assert made.status_code == 200, made.text
    # And two from the replay, which stores the steps of each order under it.
    for _ in range(2):
        await api.app.state.streams.step(slug)
    await recorder.flush()
    async with api.app.state.sessions() as session:
        workspace = await business(session, slug)
        query = select(StreamDecision.id).where(StreamDecision.workspace_id == workspace.id)
        ids = list(await session.scalars(query.order_by(StreamDecision.created_at, StreamDecision.id)))
        state = await seeded_state(session, workspace) | {"last_order": str(ids[-1])}
        session.add(DemoSeed(workspace_id=workspace.id, state=state))
        await session.commit()
    return ids


async def times(api: Api, slug: str = SHOP) -> dict[str, list[datetime]]:
    async with api.app.state.sessions() as session:
        mine = (await business(session, slug)).id
        out = {}
        for name, column, table in (
            ("orders", StreamDecision.created_at, StreamDecision),
            ("lines", Activity.created_at, Activity),
            ("steps", Span.started_at, Span),
        ):
            query = select(column).where(table.workspace_id == mine)
            if table is not StreamDecision:
                query = query.where(table.decision_id.is_not(None))
            out[name] = sorted(utc(at) for at in await session.scalars(query))
        return out


async def move(api: Api, days: float) -> str | None:
    state = api.app.state
    return await keep_week(state.sessions, state.streams, datetime.now(UTC) + timedelta(days=days))


async def test_nine_days_later_the_week_is_full_again(api: Api, templates: list[SeedTemplate]) -> None:
    await seeded_demo(api, templates)
    before = await times(api)
    assert await move(api, 0.5) is None
    assert await move(api, 9) == SHOP
    after = await times(api)
    assert before["orders"] and before["lines"] and before["steps"]
    for name, found in after.items():
        assert found == [at + timedelta(days=9) for at in before[name]], name
        assert max(found) <= datetime.now(UTC) + timedelta(days=9)
    assert await move(api, 9) is None
    assert await times(api) == after


async def test_the_week_does_not_move_under_a_run_a_replay_or_a_business_of_someone(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    async with api.app.state.sessions() as session:
        run = WorkflowRun(
            workspace_id=(await business(session)).id,
            kind="health_round",
            trigger="person",
            actor_kind="guest",
            status="needs_you",
            settings={},
            steps=[],
            trace_id="x",
        )
        session.add(run)
        await session.commit()
    assert await move(api, 9) is None
    async with api.app.state.sessions() as session:
        (await session.get(WorkflowRun, run.id)).status = "done"
        await session.commit()

    await api.client.post(
        f"{V1}/workspaces/{SHOP}/stream/control", json={"action": "start", "speed_ms": 5000}
    )
    assert await move(api, 9) is None
    await api.app.state.streams.stop(SHOP)

    async with api.app.state.sessions() as session:
        (await business(session)).owner_guest_hash = "someone"
        await session.commit()
    assert await move(api, 9) is None


async def test_the_steps_of_a_seeded_demos_orders_outlive_the_retention(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    rows = next(t for t in templates if t.slug == OTHER).stream[:2]
    await api.client.post(f"{V1}/workspaces/{OTHER}/score", json={"rows": rows})
    await api.app.state.streams.step(OTHER)
    await recorder.flush()
    kept = len((await times(api))["steps"])
    assert kept and (await times(api, OTHER))["steps"]
    await api.app.state.heartbeat.tidy(datetime.now(UTC) + timedelta(days=9))
    assert len((await times(api))["steps"]) == kept
    assert (await times(api, OTHER))["steps"] == []


async def test_a_demo_that_is_being_seeded_is_not_put_back(api: Api) -> None:
    async with api.app.state.sessions() as session:
        workspace = await business(session)
        session.add(AutomationRule(workspace_id=workspace.id, position=0, conditions=[], outcome="note_only"))
        record(session, "automation_added", GUEST, workspace)
        await session.commit()

    async def rules() -> int:
        async with api.app.state.sessions() as session:
            return await session.scalar(select(func.count()).select_from(AutomationRule))

    # Two hours in, the seeding has not reached the end where the seeded state is stored.
    await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(hours=2))
    assert await rules() == 1
    await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(hours=25))
    assert await rules() == 0
