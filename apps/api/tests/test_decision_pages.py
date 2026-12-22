"""One order by itself, and paging through a business's orders."""

import base64
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from sqlalchemy import delete, select

from app.models.entities import EXECUTION_STATUSES, Policy, StreamDecision, Workspace
from app.services.workspaces import EXECUTED, Rejected, page_mark, read_page_mark
from conftest import Api

V1 = "/api/v1"
SLUG = "fintech_checkout"
PAGES = f"{V1}/workspaces/{SLUG}/decisions"
START = datetime(2026, 1, 1, tzinfo=UTC)
# Few different moments, so that equal times are the normal case.
times = st.integers(0, 3).map(lambda step: START + timedelta(microseconds=step))


async def add_orders(
    api: Api, moments: list[datetime | None], status: str = "no_action", slug: str = SLUG
) -> list[tuple]:
    """Stores one order per moment and returns their (time, id). None leaves the time to the database
    model, and returns None as the time."""
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
        policy = await session.scalar(select(Policy).where(Policy.workspace_id == workspace.id))
        rows = [
            StreamDecision(
                id=uuid.uuid4(),
                **({} if moment is None else {"created_at": moment}),
                workspace_id=workspace.id,
                policy_id=policy.id,
                external_row_id="order",
                masked_payload={},
                predicted_class="fine",
                class_probabilities={},
                p_safe=1.0,
                ood_score=0.0,
                is_ood=False,
                value_at_risk_usd=1.0,
                alternative_actions=[],
                executed_action={
                    "changes": {},
                    "direct_cost_usd": 0.0,
                    "friction_rate": 0.0,
                    "delta_ev_usd": 0.0,
                }
                if status in EXECUTED
                else None,
                execution_status=status,
                gpu_latency_ms=1.0,
                engine_used="test",
            )
            for moment in moments
        ]
        session.add_all(rows)
        await session.commit()
        return [(moment, row.id) for moment, row in zip(moments, rows, strict=True)]


async def empty(api: Api) -> None:
    async with api.app.state.sessions() as session:
        await session.execute(delete(StreamDecision))
        await session.commit()


def newest_first(orders: list[tuple]) -> list[str]:
    by_id = sorted(orders, key=lambda order: order[1].hex)
    return [str(row_id) for _, row_id in sorted(by_id, key=lambda order: order[0], reverse=True)]


async def get_page(api: Api, **params: Any) -> dict[str, Any]:
    reply = await api.client.get(PAGES, params=params)
    assert reply.status_code == 200, reply.text
    return reply.json()


@settings(max_examples=25, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(
    first=st.lists(times, max_size=12),
    later=st.lists(st.lists(times, max_size=3), max_size=4),
    limit=st.integers(1, 5),
)
async def test_walking_the_pages_gives_every_order_once_in_one_order(
    api: Api, first: list[datetime], later: list[list[datetime]], limit: int
) -> None:
    await empty(api)
    there = await add_orders(api, first)
    whole = await get_page(api, limit=100)
    assert [d["id"] for d in whole["decisions"]] == newest_first(there)
    assert whole["total"] == len(there) and whole["next"] is None

    seen: list[str] = []
    after: dict[str, str] = {}
    everything = list(there)
    while True:
        page = await get_page(api, limit=limit, **after)
        assert len(page["decisions"]) <= limit and page["total"] == len(everything)
        seen += [d["id"] for d in page["decisions"]]
        assert len(seen) == len(set(seen))
        if page["next"] is None:
            break
        after = {"after": page["next"]}
        if later:
            everything += await add_orders(api, later.pop())

    at_start = newest_first(there)
    assert [row_id for row_id in seen if row_id in set(at_start)] == at_start


async def test_orders_saved_without_a_time_are_each_given_once(api: Api) -> None:
    await empty(api)
    await add_orders(api, [None] * 3)
    whole = [d["id"] for d in (await get_page(api, limit=100))["decisions"]]

    seen: list[str] = []
    after: dict[str, str] = {}
    for _ in whole:
        page = await get_page(api, limit=1, **after)
        seen += [d["id"] for d in page["decisions"]]
        after = {"after": page["next"]}

    assert seen == whole and len(set(seen)) == 3 and page["next"] is None


async def test_waiting_gives_only_those_a_person_must_decide(api: Api) -> None:
    await empty(api)
    waiting = await add_orders(api, [START] * 3, "awaiting_approval")
    for status in EXECUTION_STATUSES:
        if status != "awaiting_approval":
            await add_orders(api, [START], status)
    other = "another_business"
    async with api.app.state.sessions() as session:
        workspace = Workspace(
            slug=other,
            name=other,
            value_at_risk_column="amount",
            schema_profile={},
            controllable_levers=[],
        )
        session.add(workspace)
        await session.flush()
        session.add(
            Policy(
                workspace_id=workspace.id,
                version=1,
                natural_language_rules="",
                target_column="outcome",
                class_definitions={},
                safe_classes=["fine"],
            )
        )
        await session.commit()
    ((_, elsewhere),) = await add_orders(api, [START], "awaiting_approval", slug=other)

    first = await get_page(api, waiting=True, limit=2)
    rest = await get_page(api, waiting=True, limit=2, after=first["next"])

    assert [d["id"] for d in first["decisions"] + rest["decisions"]] == newest_first(waiting)
    assert first["total"] == rest["total"] == 3 and rest["next"] is None
    unfiltered = await get_page(api)
    assert unfiltered["total"] == 9 and str(elsewhere) not in [d["id"] for d in unfiltered["decisions"]]
    detail = (await api.client.get(f"{V1}/workspaces/{SLUG}")).json()
    assert detail["recent_decisions"] == (await get_page(api))["decisions"]
    summaries = (await api.client.get(f"{V1}/workspaces")).json()
    assert next(s for s in summaries if s["slug"] == SLUG)["waiting"] == 3


async def test_one_order_by_itself(api: Api) -> None:
    ((_, row_id),) = await add_orders(api, [START])
    reply = await api.client.get(f"{V1}/decisions/{row_id}")
    assert reply.status_code == 200, reply.text
    assert reply.json()["id"] == str(row_id) and reply.json()["workspace_slug"] == SLUG
    assert (await api.client.get(f"{V1}/decisions/{uuid.uuid4()}")).status_code == 404


def encoded(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode()


@pytest.mark.parametrize(
    "mark",
    [
        "",
        "é",
        "not a mark",
        encoded("2026-01-01"),
        encoded("2026-01-01|not-an-id"),
        encoded(f"0001-01-01T00:00:00+05:00|{uuid.UUID(int=1).hex}"),
    ],
)
async def test_a_broken_next_is_answered_with_a_sentence(api: Api, mark: str) -> None:
    reply = await api.client.get(PAGES, params={"after": mark})
    assert reply.status_code == 422, reply.text
    assert reply.json()["detail"].endswith("Start again without it.")


async def test_the_page_size_has_limits(api: Api) -> None:
    for limit in (0, 101):
        assert (await api.client.get(PAGES, params={"limit": limit})).status_code == 422


@given(st.datetimes(timezones=st.just(UTC)), st.uuids())
def test_a_mark_reads_back(moment: datetime, row_id: uuid.UUID) -> None:
    assert read_page_mark(page_mark(moment, row_id)) == (moment, row_id)


@given(st.one_of(st.text(), st.text().map(encoded)))
def test_any_text_is_read_or_rejected(mark: str) -> None:
    try:
        read_page_mark(mark)
    except Rejected:
        pass
