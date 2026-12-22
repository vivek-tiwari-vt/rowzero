"""Activity lines, notifications, runs and the overview: who may read what, and what is never stored."""

import asyncio
import csv
import io
import json
import math
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select

from app.models.entities import Activity, Span, StreamDecision, Team, User, Workspace
from app.routes.deps import viewer
from app.schemas.api import LlmUsage
from app.services import activity, logs, observability
from app.services.access import GUEST, SYSTEM, Viewer
from app.services.tracing import recorder
from tests.conftest import Api, ScriptedTokenFactory

V1 = "/api/v1"
MARKER = "ZZMARKERZZ"


async def business(api: Api, slug: str, **owner: object) -> Workspace:
    async with api.app.state.sessions() as session:
        workspace = Workspace(
            slug=slug,
            name=slug,
            value_at_risk_column="amount",
            schema_profile={},
            controllable_levers=[],
            **owner,
        )
        session.add(workspace)
        await session.commit()
        return workspace


async def member(api: Api, team_name: str, name: str) -> Viewer:
    async with api.app.state.sessions() as session:
        team = Team(name=team_name)
        session.add(team)
        await session.flush()
        user = User(team_id=team.id, email=f"{name}@example.com", name=name, role="admin", muted_kinds=[])
        session.add(user)
        await session.commit()
        return Viewer("member", user=user, team=team)


async def a_decision(api: Api, workspace: Workspace) -> StreamDecision:
    async with api.app.state.sessions() as session:
        decision = StreamDecision(
            workspace_id=workspace.id,
            policy_id=uuid.uuid4(),
            external_row_id="order-1",
            masked_payload={},
            predicted_class="safe",
            class_probabilities={},
            p_safe=1.0,
            ood_score=0.0,
            is_ood=False,
            value_at_risk_usd=1.0,
            alternative_actions=[],
            execution_status="no_action",
            gpu_latency_ms=1.0,
            engine_used="test",
        )
        session.add(decision)
        await session.commit()
        return decision


async def write(api: Api, *args: object, **details: object) -> None:
    async with api.app.state.sessions() as session:
        activity.record(session, *args, **details)
        await session.commit()


def as_viewer(api: Api, who: Viewer) -> None:
    api.app.dependency_overrides[viewer] = lambda: who


def heard(queue: asyncio.Queue) -> list[dict]:
    events = []
    while not queue.empty():
        name, data = queue.get_nowait()
        if name == "activity_added":
            events.append(data)
    return events


async def test_a_committed_line_is_published_without_a_name_and_a_rolled_back_one_is_not(api: Api) -> None:
    who = await member(api, "Ours", "Priya")
    public = await business(api, "public_shop")
    queue = api.app.state.streams.subscribe("public_shop")
    other = api.app.state.streams.subscribe("fintech_checkout")

    async with api.app.state.sessions() as session:
        activity.record(session, "stop_pressed", who, public)
        await session.flush()
        await session.rollback()
        assert heard(queue) == []
        async with session.begin_nested():
            activity.record(session, "stop_released", who, public)
        assert heard(queue) == [], "a savepoint is not a commit"
        await session.commit()

    [line] = heard(queue)
    assert line["kind"] == "stop_released" and line["actor"] == {
        "kind": "member",
        "name": None,
        "is_you": False,
    }
    await write(api, "part_down", SYSTEM, part="model")
    await write(api, "signed_in", who)
    assert [line["kind"] for line in heard(queue)] == ["part_down"]
    assert [line["kind"] for line in heard(other)] == ["part_down"]


async def test_a_rolled_back_savepoint_does_not_silence_the_lines_before_it(api: Api) -> None:
    public = await business(api, "public_shop")
    queue = api.app.state.streams.subscribe("public_shop")
    async with api.app.state.sessions() as session:
        activity.record(session, "stop_pressed", GUEST, public)
        await session.flush()
        savepoint = await session.begin_nested()
        activity.record(session, "stop_released", GUEST, public)
        await session.flush()
        await savepoint.rollback()
        await session.commit()
    assert [line["kind"] for line in heard(queue)] == ["stop_pressed"]


async def test_no_reading_route_shows_another_browsers_business(api: Api) -> None:
    hidden = await business(api, "their_shop", owner_guest_hash="someone-else")
    decision = await a_decision(api, hidden)
    them = Viewer("guest", guest_hash="someone-else")
    await write(api, "stop_pressed", them, hidden, decision)
    their_team = await member(api, "Theirs", "Sam")
    await write(api, "signed_in", their_team)
    with recorder.run("check_order", part="api", workspace_id=hidden.id) as run:
        with recorder.step("save", part="database"):
            pass
        run.decision_id = decision.id

    for who in (GUEST, Viewer("guest", guest_hash="me"), await member(api, "Ours", "Priya")):
        as_viewer(api, who)
        seen = (await api.client.get(f"{V1}/activity")).json()["items"]
        assert not [line for line in seen if line["kind"] in ("stop_pressed", "signed_in")]
        assert "stop_pressed" not in (await api.client.get(f"{V1}/activity.csv")).text
        body = (await api.client.get(f"{V1}/notifications")).json()
        assert not body["items"] and body["unread"] == 0
        assert (await api.client.post(f"{V1}/notifications/seen")).json()["items"] == []
        overview = (await api.client.get(f"{V1}/observability")).json()
        assert overview["orders"] == 0 and "their_shop" not in json.dumps(overview)
        for address in (
            "activity?workspace=their_shop",
            "activity.csv?workspace=their_shop",
            "observability?workspace=their_shop",
            f"runs/{run.trace_id}",
            f"decisions/{decision.id}/run",
        ):
            assert (await api.client.get(f"{V1}/{address}")).status_code == 404, address

    as_viewer(api, them)
    assert (await api.client.get(f"{V1}/activity?workspace=their_shop")).json()["items"]
    assert (await api.client.get(f"{V1}/observability")).json()["orders"] == 1
    got = (await api.client.get(f"{V1}/decisions/{decision.id}/run")).json()
    assert (got["trace_id"], got["steps"], got["external_row_id"], got["workspace_slug"]) == (
        run.trace_id,
        1,
        "order-1",
        "their_shop",
    )
    assert (await api.client.get(f"{V1}/runs/{run.trace_id}")).json() == got


async def test_names_are_given_to_the_same_team_only(api: Api) -> None:
    public = await business(api, "public_shop")
    priya = await member(api, "Ours", "=Priya")
    await write(api, "stop_pressed", priya, public)

    as_viewer(api, priya)
    [line] = (await api.client.get(f"{V1}/activity?workspace=public_shop")).json()["items"]
    assert line["actor"] == {"kind": "member", "name": "=Priya", "is_you": True}
    rows = list(csv.reader(io.StringIO((await api.client.get(f"{V1}/activity.csv")).text)))
    assert "'=Priya" in rows[1]

    as_viewer(api, GUEST)
    [line] = (await api.client.get(f"{V1}/activity?workspace=public_shop")).json()["items"]
    assert line["actor"]["name"] is None


async def test_lines_are_paged_and_filtered_by_kind(api: Api) -> None:
    public = await business(api, "public_shop")
    for kind in ("stop_pressed", "stop_released", "stop_pressed", "rules_changed"):
        await write(api, kind, GUEST, public)
    where = f"{V1}/activity?workspace=public_shop&kind=stop_pressed&kind=stop_released"
    first = (await api.client.get(f"{where}&limit=2")).json()
    assert [line["kind"] for line in first["items"]] == ["stop_pressed", "stop_released"]
    rest = (await api.client.get(where, params={"before": first["next_before"]})).json()
    assert [line["kind"] for line in rest["items"]] == ["stop_pressed"] and rest["next_before"] is None
    assert (await api.client.get(f"{V1}/activity?limit=101")).status_code == 422


async def test_unread_counts_from_the_guests_mark_or_the_members_stored_one(api: Api) -> None:
    public = await business(api, "public_shop")
    await write(api, "stop_pressed", GUEST, public)
    await write(api, "rules_changed", GUEST, public)  # not a kind that notifies
    seen = (await api.client.post(f"{V1}/notifications/seen")).json()
    assert seen["unread"] == 0
    await write(api, "stop_released", GUEST, public)
    body = (await api.client.get(f"{V1}/notifications", params={"since": seen["seen_at"]})).json()
    assert body["unread"] == 1 and [line["kind"] for line in body["items"]] == [
        "stop_released",
        "stop_pressed",
    ]

    who = await member(api, "Ours", "Priya")
    who.user.muted_kinds = ["stop_pressed"]
    as_viewer(api, who)
    body = (await api.client.get(f"{V1}/notifications")).json()
    assert body["unread"] == 1 and [line["kind"] for line in body["items"]] == ["stop_released"]
    assert (await api.client.post(f"{V1}/notifications/seen")).json()["unread"] == 0
    async with api.app.state.sessions() as session:
        assert (await session.get(User, who.user.id)).notifications_seen_at is not None


NOW = datetime(2026, 12, 21, 12, tzinfo=UTC)
generated = st.lists(
    st.tuples(
        st.sampled_from(["check_order", "api_request"]),
        st.floats(0, 3599),
        st.floats(0, 5000),
        st.booleans(),
        st.booleans(),
    ),
    max_size=40,
)


@given(generated, st.integers(1, 168))
def test_the_overview_matches_a_brute_force_count(runs: list, hours: int) -> None:
    spans, expected = [], []
    for index, (name, seconds_ago, ms, child, child_fails) in enumerate(runs):
        started = NOW - timedelta(seconds=seconds_ago)
        root = Span(
            id=uuid.uuid4(),
            trace_id=str(index),
            name=name,
            part="api",
            started_at=started,
            duration_ms=ms,
            attributes={},
        )
        spans.append(root)
        if child:
            spans.append(
                Span(
                    id=uuid.uuid4(),
                    trace_id=str(index),
                    parent_id=root.id,
                    name="ai_call",
                    part="ai",
                    started_at=started,
                    duration_ms=ms / 2,
                    error="boom" if child_fails else None,
                    attributes={"model": "m", "role": "fast", "prompt_tokens": 3},
                )
            )
        expected.append((name, ms, child, child and child_fails))

    got = observability.figures(spans, hours, NOW, {}, {})

    orders = [ms for name, ms, *_ in expected if name == "check_order"]
    assert got.orders == len(orders) == sum(bucket.orders for bucket in got.buckets)
    assert got.requests == len(expected) - len(orders)
    assert got.errors == sum(failed for *_, failed in expected) == sum(b.errors for b in got.buckets)
    assert len(got.buckets) <= observability.MAX_BUCKETS
    assert sum(cell.orders for cell in got.speed) == len(orders)
    for cell in got.speed:
        assert cell.from_ms in observability.BANDS_MS
    assert sum(call.calls for call in got.ai) == sum(child for _, _, child, _ in expected)
    assert sum(call.prompt_tokens for call in got.ai) == 3 * sum(call.calls for call in got.ai)
    assert all(call.cost_usd is None for call in got.ai)
    assert [run.duration_ms for run in got.slowest] == sorted((r[1] for r in expected), reverse=True)[:10]
    stat = next((s for s in got.steps if s.name == "check_order"), None)
    if orders:
        ordered = sorted(orders)
        assert stat.p95_ms == ordered[math.ceil(0.95 * len(ordered)) - 1]
        assert (stat.runs, stat.max_ms) == (len(orders), max(orders))


async def test_nothing_of_an_order_or_a_prompt_reaches_the_record_or_the_log(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, capsys: pytest.CaptureFixture
) -> None:
    api = api_with_llm
    logs.setup()  # again, so that its handler writes to the output captured here
    api.app.state.llm.prices = (1.0, 2.0)
    detail = (await api.client.get(f"{V1}/workspaces/fintech_checkout")).json()
    row = dict(detail["anchors"][0]["row_payload"])
    row[next(name for name, value in row.items() if isinstance(value, str))] = MARKER
    token_factory.replies = [{"content": f"reply {MARKER}"}]

    scored = await api.client.post(f"{V1}/workspaces/fintech_checkout/score?q={MARKER}", json={"rows": [row]})
    assert scored.status_code == 200
    with recorder.run("investigate", part="api"):
        await api.app.state.llm.chat("fast", [{"role": "user", "content": MARKER}], LlmUsage())

    def refuses(body: dict) -> dict:
        raise httpx.ConnectError(MARKER)

    token_factory.replies = [refuses, refuses, refuses]
    with pytest.raises(Exception), recorder.run("investigate", part="api"):  # noqa: B017, PT011
        await api.app.state.llm.chat("fast", [{"role": "user", "content": MARKER}], LlmUsage())

    await recorder.flush()
    async with api.app.state.sessions() as session:
        spans = list(await session.scalars(select(Span)))
        lines = list(await session.scalars(select(Activity)))
    stored = json.dumps(
        [[s.name, s.error, s.attributes] for s in spans] + [[a.kind, a.details] for a in lines]
    )
    logged = capsys.readouterr().out
    assert "/workspaces/{slug}/score" in logged, "the log was captured"
    assert MARKER not in stored and MARKER not in logged
    assert "127.0.0.1" not in logged and "?q=" not in logged
    names = [span.name for span in spans]
    assert "model_compute" in names and names.count("ai_call") == 2
    call = next(s for s in spans if s.name == "ai_call" and not s.error)
    assert call.attributes["finish_reason"] == "stop"
    assert call.attributes["cost_usd"] == pytest.approx((100 * 1.0 + 20 * 2.0) / 1_000_000)
    assert any(span.name == "ai_call" and span.error for span in spans)
