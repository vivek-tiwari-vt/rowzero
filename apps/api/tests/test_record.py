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

from app.models.entities import Activity, Policy, Span, StreamDecision, Team, User, Workspace
from app.routes.deps import viewer
from app.schemas.api import LlmUsage
from app.schemas.seed import SeedTemplate
from app.services import activity, logs, observability
from app.services.access import GUEST, SYSTEM, Viewer
from app.services.tracing import recorder
from tests.conftest import Api, ScriptedTokenFactory
from tests.test_access import add_business, browser, sign_up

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
        policy = Policy(
            workspace_id=workspace.id,
            version=1,
            natural_language_rules="",
            target_column="outcome",
            class_definitions={},
            safe_classes=["safe"],
        )
        session.add(policy)
        await session.flush()
        decision = StreamDecision(
            workspace_id=workspace.id,
            policy_id=policy.id,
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
        st.sampled_from([200, 404, 500, 503]),
    ),
    max_size=40,
)


def rank(values: list[float], percent: int) -> float | None:
    return sorted(values)[math.ceil(percent * len(values) / 100) - 1] if values else None


@given(generated, st.integers(1, 168))
def test_the_overview_matches_a_brute_force_count(runs: list, hours: int) -> None:
    spans, expected = [], []
    for index, (name, seconds_ago, ms, child, child_fails, status) in enumerate(runs):
        started = NOW - timedelta(seconds=seconds_ago)
        root = Span(
            id=uuid.uuid4(),
            trace_id=str(index),
            name=name,
            part="api",
            started_at=started,
            duration_ms=ms,
            attributes={"status": status} if name == "api_request" else {},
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
        server_error = name == "api_request" and status >= 500
        errors = int(server_error) + int(child and child_fails)
        expected.append((name, ms, child, errors, started))

    got = observability.figures(spans, hours, NOW, ({}, {}), observability.shown_of(spans))

    orders = [ms for name, ms, *_ in expected if name == "check_order"]
    assert got.orders == len(orders)
    assert got.requests == len(expected) - len(orders)
    assert got.errors == sum(errors > 0 for *_, errors, _ in expected)

    start = NOW - timedelta(hours=hours)
    width = timedelta(minutes=got.bucket_minutes)
    assert len(got.buckets) <= observability.MAX_BUCKETS
    assert [bucket.at for bucket in got.buckets] == [start + i * width for i in range(len(got.buckets))]
    speed = []
    for bucket in got.buckets:
        last = bucket is got.buckets[-1]
        here = [run for run in expected if bucket.at <= run[4] and (last or run[4] < bucket.at + width)]
        took = [ms for name, ms, *_ in here if name == "check_order"]
        assert (bucket.orders, bucket.requests) == (len(took), len(here) - len(took))
        assert bucket.errors == sum(errors > 0 for *_, errors, _ in here)
        assert (bucket.p50_ms, bucket.p95_ms) == (rank(took, 50), rank(took, 95))
        for low, high in ((0, 100), (100, 200), (200, 400), (400, 800), (800, 1600), (1600, None)):
            within = sum(ms >= low and (high is None or ms < high) for ms in took)
            if within:
                speed.append((bucket.at, low, high, within))
    assert [(cell.at, cell.from_ms, cell.to_ms, cell.orders) for cell in got.speed] == speed

    assert sum(call.calls for call in got.ai) == sum(child for _, _, child, *_ in expected)
    assert sum(call.prompt_tokens for call in got.ai) == 3 * sum(call.calls for call in got.ai)
    assert all(call.cost_usd is None for call in got.ai)
    assert [run.duration_ms for run in got.slowest] == sorted((r[1] for r in expected), reverse=True)[:10]
    # A run and its step count a 5xx request the same way the headline does.
    failures = {str(index): errors for index, (*_, errors, _) in enumerate(expected)}
    assert all(run.errors == failures[run.trace_id] for run in got.slowest)
    # Only the steps of checking orders are counted as steps.
    assert sum(step.errors for step in got.steps) == sum(
        errors for name, *_, errors, _ in expected if name == "check_order"
    )
    stat = next((s for s in got.steps if s.name == "check_order"), None)
    if orders:
        assert (stat.runs, stat.p95_ms, stat.max_ms) == (len(orders), rank(orders, 95), max(orders))


@pytest.mark.parametrize("first", ["=", "+", "-", "@", "\t"])
async def test_a_cell_that_could_be_read_as_a_formula_is_quoted(api: Api, first: str) -> None:
    public = await business(api, "public_shop")
    who = await member(api, "Ours", f"{first}name")
    await write(api, "stop_pressed", who, public)
    as_viewer(api, who)
    rows = list(csv.reader(io.StringIO((await api.client.get(f"{V1}/activity.csv")).text)))
    assert f"'{first}name" in rows[1]


@pytest.mark.parametrize(
    "address",
    [
        "activity?before=0001-01-01T00:00:00%2B01:00",
        "activity.csv?before=0001-01-01T00:00:00%2B01:00",
        "notifications?since=9999-12-31T23:59:59-01:00",
    ],
)
async def test_a_time_that_cannot_be_turned_into_utc_is_refused(api: Api, address: str) -> None:
    assert (await api.client.get(f"{V1}/{address}")).status_code == 422


async def test_the_run_of_an_order_is_the_one_that_checked_it(api: Api) -> None:
    public = await business(api, "public_shop")
    decision = await a_decision(api, public)
    with recorder.run("check_order", part="api", workspace_id=public.id, decision_id=decision.id) as check:
        pass
    with recorder.run("investigate", part="ai", workspace_id=public.id, decision_id=decision.id):
        pass
    got = (await api.client.get(f"{V1}/decisions/{decision.id}/run")).json()
    assert got["trace_id"] == check.trace_id


async def test_nothing_of_an_order_or_a_prompt_reaches_the_record_or_the_log(
    api_with_llm: Api, token_factory: ScriptedTokenFactory, capsys: pytest.CaptureFixture
) -> None:
    api = api_with_llm
    logs.setup()  # again, so that its handler writes to the output captured here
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
    # Lightning's own price from the list, not the pair that stands in for unlisted models.
    assert call.attributes["cost_usd"] == pytest.approx((100 * 0.06 + 20 * 0.24) / 1_000_000)
    assert any(span.name == "ai_call" and span.error for span in spans)


async def test_the_search_word_finds_an_orders_lines_and_nobody_elses(
    api: Api, templates: list[SeedTemplate]
) -> None:
    demo = f"{V1}/workspaces/fintech_checkout"
    template = next(t for t in templates if t.slug == "fintech_checkout")
    rows = [r for r in template.stream if r["ground_truth_label"] == "gift_card_triangulation"][:30]
    decisions = (await api.client.post(f"{demo}/score", json={"rows": rows})).json()["decisions"]
    order = next(d for d in decisions if d["recommended_action"])
    column, value = next(iter(order["recommended_action"]["changes"].items()))

    async def found(q: str, client: httpx.AsyncClient = api.client) -> list[dict]:
        reply = await client.get(f"{V1}/activity", params={"q": q, "limit": 100})
        assert reply.status_code == 200, reply.text
        return reply.json()["items"]

    order_id = order["external_row_id"]
    for q in (order_id, order_id.lower(), "gift card triangulation", "Gift_Card", column, str(value)):
        assert order_id in [line["external_row_id"] for line in await found(q)], q
    for q in ("%%", "__x", "gift%card"):
        assert await found(q) == [], q
    assert (await api.client.get(f"{V1}/activity", params={"q": "a"})).status_code == 422
    for address, word in (("activity", "q"), ("activity.csv", "q"), ("activity", "workspace")):
        reply = await api.client.get(f"{V1}/{address}", params={word: "a\x00b"})
        assert reply.status_code == 422, (address, word)
    csv_lines = (await api.client.get(f"{V1}/activity.csv", params={"q": order_id})).text.splitlines()
    assert csv_lines[0] == "time,kind,who,name,business,order,decision,trace,details"
    assert len(csv_lines) == len(await found(order_id)) + 1 and f",{order_id},{order['id']}," in csv_lines[1]

    await api.client.post(f"{demo}/stream/control", json={"action": "reset"})
    assert await found(order_id)

    # A typed id shaped like a phone number or a name is not kept in a public record.
    typed = [rows[0] | {"event_id": "4155550123"}, rows[1] | {"event_id": "john-smith"}]
    await api.client.post(f"{demo}/score", json={"rows": typed})
    assert not await found("4155550123") and not await found("john-smith")
    references = [line["external_row_id"] for line in await found("gift card triangulation")]
    assert any(reference.startswith("ref-") for reference in references)

    other = browser(api)
    await sign_up(other, "other@shop.test")
    slug = await add_business(other, templates, "corner_shop")
    await other.post(f"{V1}/workspaces/{slug}/score", json={"rows": rows[:5]})
    mine = await found("gift card", other)
    assert slug in {line["workspace_slug"] for line in mine}
    assert slug not in {line["workspace_slug"] for line in await found("gift card")}
