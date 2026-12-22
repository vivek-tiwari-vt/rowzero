"""The week the demo's orders are laid over: only times move, each child with its order."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from sqlalchemy import select, update

from app.db import make_engine, make_sessions
from app.models.entities import (
    Activity,
    AutomationRule,
    Base,
    Delivery,
    Policy,
    Span,
    StreamDecision,
    Team,
    WorkflowRun,
    Workspace,
)
from app.services.activity import utc
from app.services.sample_week import ALL_DAY, RHYTHMS, WINDOW, check_same_database, lay, spread
from app.services.tracing import recorder
from app.services.workspaces import Conflict, summary
from conftest import Api

V1 = "/api/v1"
NOW = datetime(2026, 3, 10, 12, 30, tzinfo=UTC)


@given(
    st.lists(st.integers(0, 3600), min_size=1, max_size=200),
    st.datetimes(datetime(2026, 1, 1), datetime(2027, 1, 1), timezones=st.just(UTC)),
    st.sampled_from([ALL_DAY, *RHYTHMS.values()]),
    st.text(max_size=8),
)
def test_orders_keep_their_order_and_nothing_lands_in_the_future(
    seconds: list[int], now: datetime, rhythm: list[float], seed: str
) -> None:
    lags = [timedelta(seconds=s) for s in seconds]
    times = lay(lags, now, rhythm, seed)
    assert all(a < b for a, b in zip(times, times[1:], strict=False)) and len(times) == len(lags)
    assert all(time + lag <= now for time, lag in zip(times, lags, strict=True))
    assert times[0] >= now - WINDOW - max(lags)
    # The newest is within the last hour unless what happened to it took longer than that.
    assert now - times[-1] <= max(timedelta(hours=1), lags[-1])
    assert times == lay(lags, now, rhythm, seed)


async def everything(api: Api) -> dict[str, dict[Any, dict]]:
    async with api.app.state.sessions() as session:
        return {
            table.name: {row.id: dict(row._mapping) for row in await session.execute(select(table))}
            for table in Base.metadata.sorted_tables
        }


async def run_spread(api: Api, now: datetime) -> dict[str, int]:
    async with api.app.state.sessions() as session, session.begin():
        return await spread(session, now)


async def test_everything_of_an_order_moves_with_it_and_nothing_else_changes(api: Api) -> None:
    mine, theirs = "fintech_checkout", "saas_churn_guard"
    state = api.app.state
    for slug in (mine, theirs):
        for _ in range(40):
            await state.streams.step(slug)
    waiting = (await api.client.get(f"{V1}/workspaces/{mine}/decisions?waiting=true")).json()["decisions"]
    approved, declined = waiting[0]["id"], waiting[1]["id"]
    assert (await api.client.post(f"{V1}/decisions/{approved}/approve", json={})).status_code == 200
    assert (await api.client.post(f"{V1}/decisions/{declined}/decline")).status_code == 200
    corrected = {"corrected_label": "legitimate"}
    assert (await api.client.post(f"{V1}/decisions/{approved}/feedback", json=corrected)).status_code == 200
    await state.heartbeat.beat(datetime.now(UTC))
    rule = {"outcome": "ask_person", "conditions": [{"field": "certainty", "op": "under", "value": 0.6}]}
    assert (await api.client.post(f"{V1}/workspaces/{mine}/automations", json=rule)).status_code < 300
    async with state.sessions() as session:
        await session.execute(update(Workspace).where(Workspace.slug == theirs).values(owner_guest_hash="x"))
        await session.commit()
    await recorder.flush()

    before = await everything(api)
    now = datetime.now(UTC) + timedelta(seconds=5)
    moved = await run_spread(api, now)
    after = await everything(api)
    assert moved[mine] == 40 and theirs not in moved

    orders = before["stream_decisions"]
    delta = {i: after["stream_decisions"][i]["created_at"] - row["created_at"] for i, row in orders.items()}
    by_trace = {orders[i]["trace_id"]: i for i in orders if orders[i]["trace_id"]}
    for line in before["activities"].values():
        if line["kind"] in ("fix_approved", "fix_declined", "correction_learned"):
            assert line["trace_id"], line["kind"]
        if line["decision_id"] and line["trace_id"]:
            by_trace.setdefault(line["trace_id"], line["decision_id"])

    def owner(table: str, row: dict) -> Any:
        if table == "stream_decisions":
            return row["id"]
        if table in ("deliveries", "activities"):
            return row["decision_id"]
        if table == "spans":
            return row["decision_id"] or by_trace.get(row["trace_id"])
        if table == "practice_orders":
            return next(i for i, o in orders.items() if o["external_row_id"] == row["external_row_id"])
        if table == "anchor_rows" and row["source"] in ("confirm", "override"):
            return next(i for i, o in orders.items() if o["ground_truth_label"] == row["assigned_label"])
        return None

    # The fix that was approved was sent in that request: its step moved with its order.
    sent = [s for s in before["spans"].values() if s["name"] == "send_to_app"]
    assert len(sent) == 1
    moved_by = after["spans"][sent[0]["id"]]["started_at"] - sent[0]["started_at"]
    assert moved_by == delta[uuid.UUID(approved)] != timedelta()

    changed = set()
    assert not before.pop("demo_seeds") and len(after["demo_seeds"]) == 1
    for table, rows in before.items():
        assert rows.keys() == after[table].keys()
        for row_id, row in rows.items():
            order = owner(table, row)
            for column, value in row.items():
                new = after[table][row_id][column]
                if isinstance(value, datetime) and order in delta:
                    assert new - value == delta[order], (table, column)
                    assert utc(new) <= now, (table, column)
                    if delta[order]:
                        changed.add(table)
                else:
                    assert new == value, (table, column)
    assert changed == {
        "stream_decisions",
        "deliveries",
        "activities",
        "spans",
        "practice_orders",
        "anchor_rows",
    }
    assert before["health_samples"] and after["health_samples"] == before["health_samples"]

    made = sorted(
        (row for row in orders.values() if row["id"] in delta and delta[row["id"]]),
        key=lambda row: row["created_at"],
    )
    times = [utc(after["stream_decisions"][row["id"]]["created_at"]) for row in made]
    assert times == sorted(times) and times[-1] - times[0] > timedelta(days=5)
    assert now - times[-1] < timedelta(hours=1)

    after = await everything(api)
    assert (await run_spread(api, now + timedelta(hours=2)))[mine] == 0
    assert await everything(api) == after


async def test_a_demo_business_says_it_is_a_sample(api: Api) -> None:
    listed = (await api.client.get(f"{V1}/workspaces")).json()
    assert listed and all(business["is_sample"] for business in listed)
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).limit(1))
        workspace.owner_guest_hash = "x"
        await session.flush()
        assert not (await summary(session, workspace, is_yours=True)).is_sample


def test_a_day_has_its_busy_hours() -> None:
    now = datetime(2026, 3, 10, 12, tzinfo=UTC)
    times = lay([timedelta()] * 700, now, RHYTHMS["fintech_checkout"], "shop")
    per_hour = [sum(time.hour == hour for time in times) for hour in range(24)]
    assert min(per_hour[17:23]) > 3 * max(per_hour[0:9])


async def in_memory(build: Any, check: Any) -> None:
    engine = make_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with make_sessions(engine)() as session:
        await build(session)
        await session.commit()
        await check(session)
    await engine.dispose()


async def business(session: Any, slug: str, orders: list[tuple[timedelta, timedelta]], **owner: Any) -> None:
    """A seeded business. Each order is (how long ago it was scored, how long after that it was answered)."""
    workspace = Workspace(
        id=uuid.uuid4(),
        slug=slug,
        name=slug,
        value_at_risk_column="amount",
        schema_profile={},
        controllable_levers=[],
        **owner,
    )
    policy = Policy(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        version=1,
        natural_language_rules="",
        target_column="label",
        class_definitions={},
        safe_classes=[],
    )
    rule = AutomationRule(workspace_id=workspace.id, position=0, conditions=[], outcome="ask_person")
    session.add(workspace)
    await session.flush()
    session.add_all([policy, rule])
    await session.flush()
    for number, (ago, lag) in enumerate(orders):
        scored = NOW - ago
        order = StreamDecision(
            id=uuid.uuid4(),
            created_at=scored,
            acted_at=scored + lag,
            workspace_id=workspace.id,
            policy_id=policy.id,
            external_row_id=str(number),
            masked_payload={},
            predicted_class="fine",
            class_probabilities={},
            p_safe=1,
            ood_score=0,
            is_ood=False,
            engine_used="test",
            value_at_risk_usd=0,
            gpu_latency_ms=1,
            execution_status="approved",
            alternative_actions=[],
        )
        sent = Delivery(
            workspace_id=workspace.id,
            decision_id=order.id,
            app="slack",
            title="t",
            body="b",
            payload={},
            status="sent",
            created_at=scored + lag,
            updated_at=scored + lag,
        )
        line = Activity(
            workspace_id=workspace.id,
            decision_id=order.id,
            trace_id=f"{slug}-{number}",
            actor_kind="guest",
            kind="fix_approved",
            created_at=scored + lag,
        )
        # As a request with no steps is stored: no business, only the trace.
        span = Span(
            trace_id=f"{slug}-{number}",
            name="api_request",
            part="api",
            started_at=scored + lag,
            created_at=scored + lag,
            duration_ms=5,
        )
        session.add(order)
        await session.flush()
        session.add_all([sent, line, span])


async def timeline(session: Any) -> dict[str, list[datetime]]:
    """By trace id of each order: every time that belongs to it, its own first."""
    lines = {line.decision_id: line for line in await session.scalars(select(Activity))}
    spans = {span.trace_id: span for span in await session.scalars(select(Span))}
    sent = {delivery.decision_id: delivery for delivery in await session.scalars(select(Delivery))}
    found = {}
    for order in await session.scalars(select(StreamDecision)):
        line = lines[order.id]
        times = [order.created_at, order.acted_at, line.created_at, spans[line.trace_id].started_at]
        times += [sent[order.id].created_at, sent[order.id].updated_at]
        found[line.trace_id] = [utc(time) for time in times]
    return found


@settings(max_examples=20, deadline=None)
@given(st.lists(st.tuples(st.integers(0, 7200), st.integers(0, 3600)), min_size=1, max_size=25))
def test_every_child_moves_by_its_orders_amount(seconds: list[tuple[int, int]]) -> None:
    lags = [(timedelta(seconds=ago + 3600), timedelta(seconds=lag)) for ago, lag in seconds]

    async def check(session: Any) -> None:
        before = await timeline(session)
        assert await spread(session, NOW) == {"shop": len(lags)}
        await session.commit()
        for trace, times in (await timeline(session)).items():
            assert len({new - old for new, old in zip(times, before[trace], strict=True)}) == 1
            assert max(times) <= NOW

    asyncio.run(in_memory(lambda session: business(session, "shop", lags), check))


async def test_one_order_from_yesterday_does_not_keep_the_rest_in_a_spike() -> None:
    orders = [(timedelta(hours=25), timedelta())] + [(timedelta(minutes=5), timedelta())] * 39

    async def check(session: Any) -> None:
        assert await spread(session, NOW) == {"shop": 40}
        times = sorted(times[0] for times in (await timeline(session)).values())
        assert times[-1] - times[0] > timedelta(days=5)

    await in_memory(lambda session: business(session, "shop", orders), check)


async def test_an_order_answered_days_later_is_said_and_nothing_is_moved() -> None:
    orders = [(timedelta(days=3), timedelta(days=3))] + [(timedelta(days=3), timedelta())] * 5

    async def check(session: Any) -> None:
        before = await timeline(session)
        with pytest.raises(Conflict, match="Rebuild the demo database"):
            await spread(session, NOW)
        assert await timeline(session) == before

    await in_memory(lambda session: business(session, "shop", orders), check)


async def test_a_team_business_stays_and_a_workflow_runs_steps_belong_to_no_order() -> None:
    orders = [(timedelta(minutes=5), timedelta())] * 3
    team = Team(id=uuid.uuid4(), name="t")

    async def build(session: Any) -> None:
        session.add(team)
        await session.flush()
        await business(session, "shop", orders)
        await business(session, "theirs", orders, owner_team_id=team.id)

    async def check(session: Any) -> None:
        # A run answered order 0 of the shop: its own step is not that order's.
        mine = await session.scalar(select(Workspace.id).where(Workspace.slug == "shop"))
        session.add(
            WorkflowRun(
                workspace_id=mine,
                kind="clear_queue",
                trigger="button",
                actor_kind="guest",
                status="done",
                trace_id="shop-0",
                steps=[],
                settings={},
            )
        )
        await session.commit()
        before = await timeline(session)
        assert await spread(session, NOW) == {"shop": 3}
        after = await timeline(session)
        assert after["theirs-0"] == before["theirs-0"]
        assert after["shop-0"][3] == before["shop-0"][3] and after["shop-0"][0] != before["shop-0"][0]
        assert after["shop-1"][3] != before["shop-1"][3]

    await in_memory(build, check)


async def test_another_database_is_refused(api: Api) -> None:
    await api.app.state.streams.step("fintech_checkout")
    async with api.app.state.sessions() as session:
        held = await session.scalar(select(StreamDecision.id))
        await check_same_database(session, [held])
        with pytest.raises(Conflict, match="DATABASE_URL"):
            await check_same_database(session, [held, uuid.uuid4()])
