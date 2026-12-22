"""The week the demo's orders are laid over: only times move, each child with its order."""

from datetime import UTC, datetime, timedelta
from typing import Any

from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select, update

from app.models.entities import Base, Workspace
from app.services.activity import utc
from app.services.sample_week import ALL_DAY, RHYTHMS, WINDOW, lay, spread
from app.services.tracing import recorder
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

    changed = set()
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

    assert (await run_spread(api, now + timedelta(hours=2)))[mine] == 0
    assert await everything(api) == after


async def test_a_demo_business_says_it_is_a_sample(api: Api) -> None:
    listed = (await api.client.get(f"{V1}/workspaces")).json()
    assert listed and all(business["is_sample"] for business in listed)
    async with api.app.state.sessions() as session:
        await session.execute(update(Workspace).values(owner_guest_hash="x"))
        await session.commit()
    assert (await api.client.get(f"{V1}/workspaces")).json() == []
