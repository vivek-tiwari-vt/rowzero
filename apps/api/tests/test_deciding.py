"""Deciding and doing: the order of authority, approvals, deliveries, the stop switch and restore."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select
from test_access import add_business, browser

from app.models.entities import Activity, AutomationRule, Delivery, Policy, Workspace
from app.schemas.api import RescueAction
from app.schemas.gpu import GPURowScore
from app.schemas.seed import SeedTemplate
from app.services import automations
from app.services.access import GUEST
from app.services.activity import record
from app.services.connectors import SENDERS, Refused
from app.services.deliveries import Sender
from app.services.scoring import Evaluation
from app.services.workspaces import get_decision
from conftest import Api

V1 = "/api/v1"
DEMO = "fintech_checkout"
CEILING = 500.0


# --- decide ---

numbers = st.floats(min_value=0, max_value=2000, allow_nan=False)
conditions = st.one_of(
    st.builds(
        lambda field, op, value: {"field": field, "column": None, "op": op, "value": value},
        st.sampled_from(["at_stake_usd", "fix_cost_usd", "worth_usd", "certainty", "unusual_score"]),
        st.sampled_from(["over", "under"]),
        numbers,
    ),
    st.builds(
        lambda op, value: {"field": "column", "column": "c", "op": op, "value": value},
        st.sampled_from(["is", "is_not", "over", "under"]),
        st.integers(0, 3),
    ),
)
rules = st.lists(
    st.builds(
        lambda conditions, outcome, is_enabled: AutomationRule(
            id=uuid.uuid4(), conditions=conditions, outcome=outcome, is_enabled=is_enabled
        ),
        st.lists(conditions, min_size=1, max_size=3),
        st.sampled_from(["start_fix", "ask_person", "note_only"]),
        st.booleans(),
    ),
    max_size=4,
)
evaluations = st.builds(
    lambda value, cost, cell, sure: Evaluation(
        row={"c": cell},
        score=GPURowScore(
            predicted_class="bad", class_probabilities={"bad": sure}, p_safe=0.1, ood_score=0.2
        ),
        value_at_risk=value,
        is_risky=True,
        is_ood=False,
        actions=[RescueAction(changes={"c": 1}, direct_cost_usd=cost, friction_rate=0, total_cost_usd=cost)],
    ),
    numbers,
    numbers,
    st.one_of(st.none(), st.integers(0, 3), st.text(max_size=3), st.booleans()),
    st.floats(0, 1),
)
policies = st.builds(
    lambda mode, limit: Policy(execution_mode=mode, auto_approve_max_cost_usd=limit),
    st.sampled_from(["shadow", "copilot", "autonomous"]),
    st.integers(0, 3000),
)


@given(evaluations, rules, policies, st.booleans())
def test_the_order_of_authority(
    evaluation: Evaluation, some: list[AutomationRule], policy: Policy, stopped: bool
) -> None:
    status, by = automations.decide(evaluation, some, policy, stopped, CEILING)
    if stopped:
        assert status != "auto_executed" and by.by == "stop"
    if policy.execution_mode == "shadow":
        assert status != "auto_executed"
    if status == "auto_executed":
        assert evaluation.actions[0].total_cost_usd <= CEILING
    enabled = [rule for rule in some if rule.is_enabled]
    assert automations.decide(evaluation, enabled, policy, stopped, CEILING) == (status, by)
    first = automations.first_match(some, evaluation)
    if by.by == "automation":
        assert by.automation_id == first.id


@given(evaluations, rules, rules, policies, st.booleans())
def test_a_rule_added_at_the_end_leaves_matched_orders_alone(
    evaluation: Evaluation,
    some: list[AutomationRule],
    more: list[AutomationRule],
    policy: Policy,
    stopped: bool,
) -> None:
    if automations.first_match(some, evaluation) is None:
        return
    before = automations.decide(evaluation, some, policy, stopped, CEILING)
    assert automations.decide(evaluation, some + more, policy, stopped, CEILING) == before


# --- through the running app ---


def source(templates: list[SeedTemplate], slug: str = DEMO) -> SeedTemplate:
    return next(template for template in templates if template.slug == slug)


async def scored(api: Api, templates: list[SeedTemplate], count: int = 40) -> list[dict[str, Any]]:
    reply = await api.client.post(
        f"{V1}/workspaces/{DEMO}/score", json={"rows": source(templates).stream[:count]}
    )
    assert reply.status_code == 200, reply.text
    return reply.json()["decisions"]


def waiting_in(decisions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [d for d in decisions if d["execution_status"] == "awaiting_approval"]


async def lines(api: Api, kind: str) -> list[dict[str, Any]]:
    return (await api.client.get(f"{V1}/activity", params={"kind": kind, "limit": 100})).json()["items"]


async def test_two_answers_at_once_act_once(api: Api, templates: list[SeedTemplate]) -> None:
    decision = waiting_in(await scored(api, templates))[0]
    path = f"{V1}/decisions/{decision['id']}"
    replies = await asyncio.gather(
        api.client.post(f"{path}/approve", json={}), api.client.post(f"{path}/approve", json={})
    )
    assert sorted(reply.status_code for reply in replies) == [200, 409]
    assert (await api.client.post(f"{path}/decline")).status_code == 409
    assert len(await lines(api, "fix_approved")) == 1 and not await lines(api, "fix_declined")
    [sent] = (await api.client.get(f"{V1}/workspaces/{DEMO}/deliveries")).json()
    assert (sent["app"], sent["status"], sent["attempts"]) == ("practice_orders", "sent", 1)
    [order] = (await api.client.get(f"{V1}/workspaces/{DEMO}/practice-orders")).json()
    chosen = next(r for r in replies if r.status_code == 200).json()["executed_action"]
    assert order["changes"] == chosen["changes"]


async def test_a_declined_order_sends_nothing(api: Api, templates: list[SeedTemplate]) -> None:
    decision = waiting_in(await scored(api, templates))[0]
    reply = await api.client.post(f"{V1}/decisions/{decision['id']}/decline")
    assert reply.json()["execution_status"] == "declined" and reply.json()["executed_action"] is None
    assert len(await lines(api, "fix_declined")) == 1
    assert (await api.client.get(f"{V1}/workspaces/{DEMO}/deliveries")).json() == []


async def test_an_unconnected_app_shows_its_text_and_sends_nothing(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    switched = await api.client.put(f"{base}/apps/chat", json={"is_on": True})
    assert (switched.json()["state"], switched.json()["is_on"]) == ("needs_key", True)
    assert (await api.client.put(f"{base}/apps/token_factory", json={"is_on": False})).status_code == 409
    decision = waiting_in(await scored(api, templates))[0]
    shown = (await api.client.get(f"{V1}/decisions/{decision['id']}/messages")).json()
    await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})
    by_app = {d["app"]: d for d in (await api.client.get(f"{base}/deliveries")).json()}
    assert by_app["chat"]["status"] == "not_connected"
    assert by_app["chat"]["body"] == next(m["body"] for m in shown if m["app"] == "chat")
    apps = {a["app"]: a for a in (await api.client.get(f"{base}/apps")).json()}
    assert apps["practice_orders"]["sent"] == 1 and apps["chat"]["sent"] == 0
    assert apps["hugging_face"]["state"] == "ready" and apps["nebius_gpu"]["state"] == "needs_key"


async def approve_without_sending(api: Api, decision_id: str) -> uuid.UUID:
    """What is left when the process dies between the commit and the send."""
    async with api.app.state.sessions() as session:
        decision, workspace = await get_decision(session, uuid.UUID(decision_id), GUEST)
        [delivery_id] = await automations.answer(session, GUEST, decision, workspace, 0)
    return delivery_id


async def delivery(api: Api, delivery_id: uuid.UUID) -> Delivery:
    async with api.app.state.sessions() as session:
        return await session.get(Delivery, delivery_id)


async def test_a_delivery_left_by_a_crash_is_sent_on_the_next_beat_once(
    api: Api, templates: list[SeedTemplate]
) -> None:
    delivery_id = await approve_without_sending(api, waiting_in(await scored(api, templates))[0]["id"])
    assert (await delivery(api, delivery_id)).status == "waiting"
    for _ in range(2):
        await api.app.state.heartbeat.beat(datetime.now(UTC))
    left = await delivery(api, delivery_id)
    assert (left.status, left.attempts) == ("sent", 1)


class OutsideApp:
    """Stands in for an app at the far end of the network."""

    def __init__(self, error: Exception) -> None:
        self.error = error
        self.calls = 0

    async def send(self, session: Any, delivery: Delivery) -> None:
        self.calls += 1
        raise self.error


async def test_a_refused_delivery_is_tried_again_after_1_4_and_16_seconds(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch
) -> None:
    delivery_id = await approve_without_sending(api, waiting_in(await scored(api, templates))[0]["id"])
    app = OutsideApp(Refused("no"))
    monkeypatch.setitem(SENDERS, "practice_orders", app)
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    sender = Sender(api.app.state.sessions, sleep=sleep)
    await sender.send([delivery_id])
    await asyncio.gather(*sender.retries)
    left = await delivery(api, delivery_id)
    assert (waits, app.calls, left.status) == ([1, 4, 16], 4, "failed")
    assert len(await lines(api, "delivery_failed")) == 1
    # A person's button, then the heartbeat's own timing.
    monkeypatch.setitem(SENDERS, "practice_orders", OutsideApp(Refused("still no")))
    start = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        row = await session.get(Delivery, delivery_id)
        row.status, row.attempts = "waiting", 0
        await session.commit()
    for seconds, tries in ((0, 1), (0.5, 1), (1, 2), (4, 2), (5, 3)):
        await sender.beat(start + timedelta(seconds=seconds))
        assert (await delivery(api, delivery_id)).attempts == tries, seconds


async def test_a_send_that_timed_out_is_never_sent_again_by_itself(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch
) -> None:
    delivery_id = await approve_without_sending(api, waiting_in(await scored(api, templates))[0]["id"])
    app = OutsideApp(TimeoutError())
    monkeypatch.setitem(SENDERS, "practice_orders", app)
    await api.app.state.sender.send([delivery_id])
    await api.app.state.sender.beat(datetime.now(UTC) + timedelta(days=1))
    assert app.calls == 1 and (await delivery(api, delivery_id)).status == "unsure"
    monkeypatch.undo()
    again = await api.client.post(f"{V1}/deliveries/{delivery_id}/retry")
    assert again.json()["status"] == "sent", again.text
    assert (await api.client.post(f"{V1}/deliveries/{delivery_id}/retry")).status_code == 409


async def test_stop_wins_over_rules_the_limit_and_a_queued_fix(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    decisions = waiting_in(await scored(api, templates))
    delivery_id = await approve_without_sending(api, decisions[0]["id"])
    stopped = await api.client.put(f"{base}/stop", json={"is_stopped": True})
    assert stopped.json()["is_stopped"]
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    assert (await delivery(api, delivery_id)).status == "waiting"
    assert (await api.client.post(f"{V1}/decisions/{decisions[1]['id']}/approve", json={})).status_code == 409
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}
    await api.client.post(f"{base}/automations", json=rule)
    while_stopped = await scored(api, templates)
    assert not [d for d in while_stopped if d["execution_status"] == "auto_executed"]
    assert {d["decided_by"]["by"] for d in waiting_in(while_stopped)} == {"stop"}
    await api.client.put(f"{base}/stop", json={"is_stopped": False})
    assert (await delivery(api, delivery_id)).status == "sent"


async def test_no_rule_or_limit_starts_a_fix_above_the_ceiling(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    levers = [lever.model_dump() for lever in source(templates).controllable_levers]
    for option in levers[0]["options"]:
        option["direct_cost_usd"] = 600
    changed = await api.client.put(
        f"{base}/policy",
        json={
            "controllable_levers": levers[:1],
            "execution_mode": "autonomous",
            "auto_approve_max_cost_usd": 100000,
        },
    )
    assert changed.status_code == 200, changed.text
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}
    for with_rule in (False, True):
        if with_rule:
            assert (await api.client.post(f"{base}/automations", json=rule)).status_code == 201
        # Large orders, so that a fix of 600 dollars is still worth it.
        column = source(templates).value_at_risk_column
        rows = [row | {column: 50_000} for row in source(templates).stream[:64]]
        reply = await api.client.post(f"{base}/score", json={"rows": rows})
        fixes = [d for d in reply.json()["decisions"] if d["recommended_action"]]
        dear = [d for d in fixes if d["recommended_action"]["total_cost_usd"] > CEILING]
        assert dear, "no fix above the ceiling, so this test would prove nothing"
        assert {d["execution_status"] for d in dear} == {"awaiting_approval"}


async def test_rules_start_fixes_count_them_and_can_be_tried(api: Api, templates: list[SeedTemplate]) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    waiting = len(waiting_in(await scored(api, templates)))
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}
    tried = (await api.client.post(f"{base}/automations/try", json=rule)).json()
    assert tried["matched"] == tried["orders"] >= waiting
    assert tried["before"]["ask_person"] - tried["after"]["ask_person"] == tried["after"]["start_fix"] > 0
    assert (await api.client.get(f"{base}/automations")).json() == []
    added = (await api.client.post(f"{base}/automations", json=rule)).json()
    started = [d for d in await scored(api, templates) if d["execution_status"] == "auto_executed"]
    assert started and {d["decided_by"]["automation_id"] for d in started} == {added["id"]}
    assert (await api.client.get(f"{base}/automations")).json()[0]["matched"] == len(started)
    assert len(await lines(api, "fix_started")) == len(started)
    assert len((await api.client.get(f"{base}/practice-orders")).json()) == len(
        {d["external_row_id"] for d in started}
    )
    free = {
        "conditions": [{"field": "problem", "op": "is", "value": "words of my own"}],
        "outcome": "ask_person",
    }
    assert (await api.client.post(f"{base}/automations", json=free)).status_code == 422
    second = (await api.client.post(f"{base}/automations", json=rule | {"outcome": "note_only"})).json()
    order = {"ids": [second["id"], added["id"]]}
    ordered = (await api.client.put(f"{base}/automations/order", json=order)).json()
    assert [r["id"] for r in ordered] == order["ids"]
    off = await api.client.patch(f"{V1}/automations/{second['id']}", json={"is_enabled": False})
    assert off.json()["is_enabled"] is False
    assert (await api.client.delete(f"{V1}/automations/{second['id']}")).status_code == 204


async def as_seeded(api: Api) -> dict[str, Any]:
    detail = (await api.client.get(f"{V1}/workspaces/{DEMO}")).json()
    base = f"{V1}/workspaces/{DEMO}"
    return {
        "policy": {k: v for k, v in detail["policy"].items() if k != "version"},
        "levers": detail["controllable_levers"],
        "anchors": detail["anchors"],
        "rules": (await api.client.get(f"{base}/automations")).json(),
        "stopped": next(
            w["is_stopped"] for w in (await api.client.get(f"{V1}/workspaces")).json() if w["slug"] == DEMO
        ),
        "apps": {
            a["app"]: a["is_on"] for a in (await api.client.get(f"{base}/apps")).json() if a["can_switch"]
        },
    }


async def spoil(api: Api, templates: list[SeedTemplate]) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    seed = (await api.client.get(base)).json()
    decision = waiting_in(await scored(api, templates))[0]
    corrected = await api.client.post(
        f"{V1}/decisions/{decision['id']}/feedback",
        json={"corrected_label": source(templates).safe_classes[0]},
    )
    assert corrected.status_code == 200, corrected.text
    for method, url, body in (
        ("PATCH", f"{base}/anchors/{seed['anchors'][0]['id']}", {"is_enabled": False}),
        ("PUT", f"{base}/policy", {"risk_threshold": 0.7, "execution_mode": "autonomous"}),
        (
            "POST",
            f"{base}/automations",
            {"conditions": [{"field": "certainty", "op": "over", "value": 0}], "outcome": "note_only"},
        ),
        ("PUT", f"{base}/apps/practice_orders", {"is_on": False}),
        ("PUT", f"{base}/stop", {"is_stopped": True}),
    ):
        reply = await api.client.request(method, url, json=body)
        assert reply.status_code < 300, reply.text


async def test_after_restore_a_demo_equals_its_seed(api: Api, templates: list[SeedTemplate]) -> None:
    seed = await as_seeded(api)
    await spoil(api, templates)
    assert await as_seeded(api) != seed
    assert (await api.client.post(f"{V1}/workspaces/{DEMO}/restore")).status_code == 200
    assert await as_seeded(api) == seed
    assert (await api.client.get(f"{V1}/workspaces/{DEMO}")).json()["recent_decisions"]


async def test_a_demo_left_alone_for_an_hour_is_put_back(api: Api, templates: list[SeedTemplate]) -> None:
    seed = await as_seeded(api)
    await spoil(api, templates)
    heartbeat = api.app.state.heartbeat
    await heartbeat.beat(datetime.now(UTC) + timedelta(minutes=59))
    assert await as_seeded(api) != seed
    for minutes in (61, 62):
        await heartbeat.beat(datetime.now(UTC) + timedelta(minutes=minutes))
    assert await as_seeded(api) == seed
    async with api.app.state.sessions() as session:
        restored = await session.scalars(
            select(Activity)
            .join(Workspace, Workspace.id == Activity.workspace_id)
            .where(Workspace.slug == DEMO, Activity.actor_kind == "system", Activity.kind == "rules_changed")
        )
        assert len(list(restored)) == 1


async def test_every_change_writes_its_line_and_a_benchmark_is_its_own_run(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    anchor = (await api.client.get(base)).json()["anchors"][0]["id"]
    await spoil(api, templates)
    await api.client.put(f"{base}/stop", json={"is_stopped": False})
    for action in ("start", "pause", "reset"):
        await api.client.post(f"{base}/stream/control", json={"action": action})
    await api.client.patch(f"{base}/anchors/{anchor}", json={"is_enabled": True})
    await api.client.post(f"{V1}/finops/simulate-preemption")
    assert "arena_summary" in (await api.client.post(f"{base}/arena/run", json={})).text
    for kind in (
        "limit_changed",
        "example_switched",
        "correction_learned",
        "replay_started",
        "replay_paused",
        "replay_reset",
        "recovery_drill",
        "benchmark_run",
        "app_switched",
        "stop_pressed",
        "stop_released",
        "automation_added",
    ):
        assert await lines(api, kind), kind
    [benchmark] = await lines(api, "benchmark_run")
    run = (await api.client.get(f"{V1}/runs/{benchmark['trace_id']}")).json()
    assert (run["name"], run["workspace_slug"]) == ("benchmark", DEMO)


async def test_a_checked_order_records_its_steps(api: Api, templates: list[SeedTemplate]) -> None:
    await api.client.put(f"{V1}/workspaces/{DEMO}/policy", json={"execution_mode": "autonomous"})
    decisions = await scored(api, templates)
    assert any(d["execution_status"] == "auto_executed" for d in decisions)
    run = (await api.client.get(f"{V1}/decisions/{decisions[0]['id']}/run")).json()
    assert {span["name"] for span in run["spans"]} >= {
        "check_order",
        "hide_details",
        "load_rules",
        "ask_model",
        "model_compute",
        "price_fixes",
        "check_limits",
        "save",
        "send_to_app",
    }


async def test_a_line_of_a_private_business_is_not_for_everyone(
    api: Api, templates: list[SeedTemplate]
) -> None:
    owner = browser(api)
    slug = await add_business(owner, templates, "corner_shop")
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
        record(session, "recovery_drill", GUEST, workspace)
        await session.commit()
    mine = (await owner.get(f"{V1}/activity", params={"kind": "recovery_drill"})).json()["items"]
    assert len(mine) == 1
    assert not await lines(api, "recovery_drill")
