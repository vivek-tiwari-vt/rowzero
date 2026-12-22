"""What keeps a shared demo usable for weeks: a replay that never ends, and a week that stays this week."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from test_composio import FakeComposio, connected

from app.config import Settings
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
from app.services.connectors import outside
from app.services.gpu_client import GpuClient
from app.services.own_ai.store import _from_orders
from app.services.restore import seeded_state
from app.services.sample_week import belongings, keep_week
from app.services.stream_manager import StreamManager
from app.services.tracing import recorder
from app.services.workshop.pool import collect, key
from app.services.workspaces import active_policy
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


async def test_a_replay_nobody_watches_stops_where_its_round_ends(api: Api) -> None:
    streams = api.app.state.streams
    jump(api, 198)
    await streams.control(SHOP, "start", 1)
    async with asyncio.timeout(10):
        await streams.stream(SHOP).task
    assert streams.stream(SHOP).position == 200

    queue = streams.subscribe(SHOP)
    jump(api, 399)
    await streams.control(SHOP, "start", 1)
    async with asyncio.timeout(10):
        for _ in range(3):
            while (await queue.get())[0] != "decision_created":
                pass
    assert streams.stream(SHOP).position >= 402 and streams.stream(SHOP).running
    streams.unsubscribe(SHOP, queue)
    await streams.stop(SHOP)


async def names_by_time(api: Api) -> list[str]:
    async with api.app.state.sessions() as session:
        query = select(StreamDecision.external_row_id).order_by(StreamDecision.created_at)
        return list(await session.scalars(query))


async def test_later_orders_stay_after_the_seeded_ones(api: Api, templates: list[SeedTemplate]) -> None:
    await seeded_demo(api, templates)
    await api.app.state.streams.step(SHOP)
    before = await names_by_time(api)
    assert await move(api, 9) == SHOP
    assert await names_by_time(api) == before[:-1]  # what was added since the seed goes


async def test_one_demo_that_cannot_be_moved_does_not_stop_the_others(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await seeded_demo(api, templates)
    async with api.app.state.sessions() as session:
        first = await business(session, OTHER)  # before the shop by name
        session.add(DemoSeed(workspace_id=first.id, state={"last_order": "broken"}))
        await session.commit()
    assert await move(api, 9) == SHOP


async def visitors_orders(api: Api, count: int) -> list[str]:
    return [(await api.app.state.streams.step(SHOP)).external_row_id for _ in range(count)]


async def test_visitors_orders_above_the_limit_go_before_the_week_moves(
    api: Api, templates: list[SeedTemplate], monkeypatch
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    await visitors_orders(api, 3)
    monkeypatch.setattr(replay_rows, "MAX_ROWS", 10)
    assert await move(api, 9) == SHOP
    assert await names_by_time(api) == seeded


async def test_the_limit_holds_within_the_week_too_and_a_few_go_at_a_time(
    api: Api, templates: list[SeedTemplate], monkeypatch
) -> None:
    await seeded_demo(api, templates)
    seeded = await names_by_time(api)
    later = await visitors_orders(api, 3)
    monkeypatch.setattr(replay_rows, "MAX_ROWS", 10)
    monkeypatch.setattr(replay_rows, "BATCH", 2)

    async def drop() -> list[str]:
        async with api.app.state.sessions() as session:
            await replay_rows.drop_old(session, await business(session), 200, datetime.now(UTC))
            await session.commit()
        return await names_by_time(api)

    assert await drop() == seeded + later  # recent orders stay below the ceiling
    monkeypatch.setattr(replay_rows, "CEILING_ROWS", 0)
    assert await drop() == seeded + later[2:]
    assert await drop() == seeded


async def test_the_newest_seeded_order_is_never_removed(
    api: Api, templates: list[SeedTemplate], monkeypatch
) -> None:
    ids = await seeded_demo(api, templates)
    monkeypatch.setattr(replay_rows, "MAX_ROWS", 1)
    async with api.app.state.sessions() as session:
        workspace = await business(session)
        await replay_rows.drop_old(session, workspace, 200, datetime.now(UTC) + timedelta(days=9))
        await session.commit()
        assert list(await session.scalars(select(StreamDecision.id))) == ids[-1:]


async def steps_of(api: Api, ids: list[uuid.UUID]) -> int:
    async with api.app.state.sessions() as session:
        workspace = await business(session)
        orders = list(await session.scalars(select(StreamDecision).where(StreamDecision.id.in_(ids))))
        found = await belongings(session, workspace, orders)
        return sum(name == "started_at" for rows in found.values() for _, name in rows)


async def test_the_retention_keeps_every_step_of_the_seed_and_no_later_one(
    api: Api, templates: list[SeedTemplate]
) -> None:
    ids = await seeded_demo(api, templates)
    async with api.app.state.sessions() as session:
        await session.execute(delete(DemoSeed))
        await session.commit()
    # A correction is a request of its own: its steps carry no order id.
    order = await api.client.get(f"{V1}/decisions/{ids[0]}")
    reply = await api.client.post(
        f"{V1}/decisions/{ids[0]}/feedback", json={"corrected_label": order.json()["predicted_class"]}
    )
    assert reply.status_code == 200, reply.text
    await recorder.flush()
    async with api.app.state.sessions() as session:
        workspace = await business(session)
        state = await seeded_state(session, workspace) | {"last_order": str(ids[-1])}
        session.add(DemoSeed(workspace_id=workspace.id, state=state))
        await session.commit()
    # Long after the seed: more than the hour a seed takes to answer an order.
    async with api.app.state.sessions() as session:
        for span in await session.scalars(select(Span)):
            span.started_at -= timedelta(hours=2)
        for one in await session.scalars(select(StreamDecision)):
            one.created_at -= timedelta(hours=2)
        await session.commit()
    seeded = await steps_of(api, ids)
    await visitors_orders(api, 2)
    await recorder.flush()
    async with api.app.state.sessions() as session:
        later = set(await session.scalars(select(StreamDecision.id))) - set(ids)
    assert await steps_of(api, list(later))
    await api.app.state.heartbeat.tidy(datetime.now(UTC) + timedelta(days=9))
    assert await steps_of(api, ids) == seeded
    assert await steps_of(api, list(later)) == 0


async def test_a_moved_week_brings_nothing_back_as_unread(api: Api, templates: list[SeedTemplate]) -> None:
    ids = await seeded_demo(api, templates)

    async def say() -> None:
        async with api.app.state.sessions() as session:
            decision = await session.get(StreamDecision, ids[0])
            record(session, "approval_needed", GUEST, await business(session), decision)
            await session.commit()

    async def unread(since: datetime) -> int:
        reply = await api.client.get(f"{V1}/notifications", params={"since": since.isoformat()})
        return reply.json()["unread"]

    async with api.app.state.sessions() as session:
        for line in await session.scalars(select(Activity)):
            line.created_at -= timedelta(days=3)
        for one in await session.scalars(select(StreamDecision)):
            one.created_at -= timedelta(days=3)
        for span in await session.scalars(select(Span)):
            span.started_at -= timedelta(days=3)
            span.created_at -= timedelta(days=3)
        await session.commit()
    seen = datetime.now(UTC) - timedelta(days=1)
    assert await unread(seen) == 0
    state = api.app.state
    assert await keep_week(state.sessions, state.streams, datetime.now(UTC)) == SHOP
    assert await unread(seen) == 0
    await say()
    assert await unread(seen) == 1


async def test_a_second_round_teaches_each_thing_once(settings: Settings, gpu: GpuClient) -> None:
    async with connected(settings, gpu, FakeComposio()) as api:
        streams = api.app.state.streams
        async with api.app.state.sessions() as session:
            workspace = await business(session, OTHER)

        async def stepped(position: int) -> StreamDecision:
            stream = streams.stream(OTHER)
            stream.position, stream.restored = position, True
            made = await streams.step(OTHER)
            async with api.app.state.sessions() as session:
                return await session.get(StreamDecision, made.id)

        position = 0
        while not (first := await stepped(position)).recommended_action:
            position += 1
        await stepped(199)  # the next round is added
        again = await stepped(200 + position)
        assert again.external_row_id != first.external_row_id
        async with api.app.state.sessions() as session:
            pool = await collect(session, workspace, await active_policy(session, workspace))
            wanted = key(first.masked_payload, pool.kinds)
            learned = [r for r in pool.rows if key(r.values, pool.kinds) == wanted]
            assert len([r for r in learned if r.origin == "known_outcome"]) == 1
            first.recommended_action = first.recommended_action or again.recommended_action
            lines = [await outside.line_of(session, one, workspace) for one in (first, again)]
            assert lines[0] == lines[1]


async def test_orders_that_look_alike_and_ended_differently_are_both_learned(api: Api) -> None:
    rows = await rows_of(api)
    one, two = rows[0], next(r for r in rows if r.ground_truth_label != rows[0].ground_truth_label)
    async with api.app.state.sessions() as session:
        stored = await session.get(WorkspaceRow, two.id)
        stored.masked_payload = one.masked_payload | {"shipment_id": stored.external_row_id}
        await session.commit()
    for position in (one.position, two.position):
        jump(api, position)
        await api.app.state.streams.step(SHOP)
    async with api.app.state.sessions() as session:
        workspace = await business(session)
        pool = await collect(session, workspace, await active_policy(session, workspace))
    wanted = key(one.masked_payload, pool.kinds)
    ended = [
        r.label for r in pool.rows if r.origin == "known_outcome" and key(r.values, pool.kinds) == wanted
    ]
    assert sorted(ended) == sorted([one.ground_truth_label, two.ground_truth_label])


async def test_notes_that_came_again_are_gathered_once(api: Api) -> None:
    async with api.app.state.sessions() as session:
        workspace = await business(session, "saas_churn_guard")
        once = await _from_orders(session, workspace, 5000)
        await replay_rows.add_round(session, workspace, 200)
        assert await _from_orders(session, workspace, 5000) == once
