"""Deciding and doing: the order of authority, approvals, deliveries, the stop switch and restore."""

import asyncio
import os
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from test_access import add_business, browser, business
from test_endless import move
from test_workflows import finished

from app.models.entities import (
    Activity,
    AnchorRow,
    AutomationRule,
    DataVersion,
    Delivery,
    DemoSeed,
    Policy,
    Span,
    StreamDecision,
    TrainedModel,
    Workflow,
    WorkflowRun,
    Workspace,
    WorkspaceRow,
)
from app.schemas.api import RescueAction
from app.schemas.automations import Condition
from app.schemas.gpu import GPURowScore
from app.schemas.seed import SeedTemplate
from app.services import automations
from app.services import restore as restoring
from app.services.access import GUEST
from app.services.activity import record
from app.services.automations import MAX_RULES
from app.services.connectors import SENDERS, Refused
from app.services.deliveries import Sender
from app.services.restore import seeded_state
from app.services.scoring import Evaluation
from app.services.tracing import recorder
from app.services.workflows import clear_queue
from app.services.workflows.engine import Stopped
from app.services.workspaces import RECENT_DECISIONS, NotFound, get_decision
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
    first = next(
        (
            rule
            for rule in enabled
            if all(automations.holds(Condition.model_validate(c), evaluation) for c in rule.conditions)
        ),
        None,
    )
    if by.by == "automation":
        assert by.automation_id == first.id
    cheap = evaluation.actions[0].total_cost_usd <= CEILING
    if first and not stopped and policy.execution_mode != "shadow" and cheap:
        assert (status, by.automation_id) == (STATUS_OF[first.outcome], first.id)


STATUS_OF = {"start_fix": "auto_executed", "ask_person": "awaiting_approval", "note_only": "shadow_logged"}

# A different value in every field, so that a rule reading the wrong one is caught.
KNOWN = Evaluation(
    row={"count": 5, "word": "x", "blank": None},
    score=GPURowScore(predicted_class="bad", class_probabilities={"bad": 0.7}, p_safe=0.1, ood_score=0.4),
    value_at_risk=100,
    is_risky=True,
    is_ood=False,
    actions=[
        RescueAction(changes={}, direct_cost_usd=1, friction_rate=0, total_cost_usd=20, delta_ev_usd=50)
    ],
)


@pytest.mark.parametrize(
    ("field", "column", "value"),
    [
        ("at_stake_usd", None, 100),
        ("fix_cost_usd", None, 20),
        ("worth_usd", None, 50),
        ("certainty", None, 0.7),
        ("unusual_score", None, 0.4),
        ("column", "count", 5),
    ],
)
def test_each_field_is_compared_with_its_own_figure(field: str, column: str | None, value: float) -> None:
    def holds(op: str, other: float) -> bool:
        return automations.holds(Condition(field=field, column=column, op=op, value=other), KNOWN)

    assert holds("over", value * 0.9) and not holds("over", value)
    assert holds("under", value * 1.1) and not holds("under", value)


@pytest.mark.parametrize(
    ("field", "column", "op", "value", "expected"),
    [
        ("problem", None, "is", "bad", True),
        ("problem", None, "is", "good", False),
        ("problem", None, "is_not", "good", True),
        ("problem", None, "is_not", "bad", False),
        ("column", "word", "is", "x", True),
        ("column", "word", "is", "y", False),
        ("column", "word", "is_not", "x", False),
        ("column", "word", "over", 0, False),
        ("column", "blank", "is_not", "x", False),
        ("column", "absent", "under", 10, False),
    ],
)
def test_words_and_missing_cells(
    field: str, column: str | None, op: str, value: str | int, expected: bool
) -> None:
    condition = Condition(field=field, column=column, op=op, value=value)
    assert automations.holds(condition, KNOWN) is expected


@pytest.mark.parametrize(("outcome", "status"), STATUS_OF.items())
def test_a_rule_that_holds_does_what_it_says(outcome: str, status: str) -> None:
    rule = AutomationRule(
        id=uuid.uuid4(),
        conditions=[{"field": "problem", "column": None, "op": "is", "value": "bad"}],
        outcome=outcome,
        is_enabled=True,
    )
    policy = Policy(execution_mode="copilot", auto_approve_max_cost_usd=0)
    verdict = automations.decide(KNOWN, [rule], policy, False, CEILING)
    assert (verdict.status, verdict.by.automation_id) == (status, rule.id)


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


async def test_the_waiting_total_counts_orders_the_screen_has_not_loaded(
    api: Api, templates: list[SeedTemplate]
) -> None:
    async def total() -> int:
        return next(
            w["waiting"] for w in (await api.client.get(f"{V1}/workspaces")).json() if w["slug"] == DEMO
        )

    before = await total()
    waiting = [d for _ in range(6) for d in waiting_in(await scored(api, templates))]
    assert len(waiting) > RECENT_DECISIONS
    assert await total() == before + len(waiting)
    await api.client.post(f"{V1}/decisions/{waiting[0]['id']}/approve", json={})
    assert await total() == before + len(waiting) - 1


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

    DEFAULT_ON = True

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
    await asyncio.gather(*sender.tasks.values())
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
        await raise_stakes(api, source(templates).value_at_risk_column, 50_000)
        rows = source(templates).stream[:64]
        reply = await api.client.post(f"{base}/score", json={"rows": rows})
        fixes = [d for d in reply.json()["decisions"] if d["recommended_action"]]
        dear = [d for d in fixes if d["recommended_action"]["total_cost_usd"] > CEILING]
        assert dear, "no fix above the ceiling, so this test would prove nothing"
        assert {d["execution_status"] for d in dear} == {"awaiting_approval"}


async def raise_stakes(api: Api, column: str, amount: float) -> None:
    """A demo scores only its stored rows, so large orders are put into them."""
    async with api.app.state.sessions() as session:
        for row in await session.scalars(select(WorkspaceRow)):
            row.masked_payload = row.masked_payload | {column: amount}
        await session.commit()


async def test_rules_start_fixes_count_them_and_can_be_tried(api: Api, templates: list[SeedTemplate]) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    waiting = len(waiting_in(await scored(api, templates)))
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "start_fix"}
    tried = (await api.client.post(f"{base}/automations/try", json=rule)).json()
    assert tried["matched"] == tried["orders"] >= waiting
    assert tried["before"]["ask_person"] - tried["after"]["ask_person"] == tried["after"]["start_fix"] > 0
    assert (await api.client.get(f"{base}/automations")).json() == []
    assert tried["started_cost_usd"] > 0 and tried["started_worth_usd"] > 0
    none = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 1e12}], "outcome": "start_fix"}
    await api.client.put(f"{base}/policy", json={"execution_mode": "autonomous"})
    unmatched = (await api.client.post(f"{base}/automations/try", json=none)).json()
    assert unmatched["after"]["start_fix"] > 0, "no fix starts without the rule, so this proves nothing"
    figures = (unmatched["matched"], unmatched["started_cost_usd"], unmatched["started_worth_usd"])
    assert figures == (0, 0, 0)
    await api.client.put(f"{base}/policy", json={"execution_mode": "copilot"})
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


async def set_up_work(api: Api) -> None:
    """A workflow and a live model, which no route makes yet."""
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == DEMO))
        data = DataVersion(
            id=uuid.uuid4(), workspace_id=workspace.id, number=1, rows=[], removed=0, report={}
        )
        session.add(data)
        await session.flush()
        session.add(
            TrainedModel(
                workspace_id=workspace.id,
                data_version_id=data.id,
                job="problem",
                target="label",
                number=1,
                family="trees",
                recipe={},
                uses_made_up=False,
                status="live",
                results={},
                fingerprint="f",
            )
        )
        session.add(Workflow(workspace_id=workspace.id, kind="clear_queue", is_on=True, settings={}))
        await session.commit()


async def stored_work(api: Api) -> tuple[list[str], list[str]]:
    async with api.app.state.sessions() as session:
        workflows = await session.scalars(select(Workflow.kind))
        live = await session.scalars(select(TrainedModel.family).where(TrainedModel.status == "live"))
        return list(workflows), list(live)


async def as_seeded(api: Api) -> dict[str, Any]:
    detail = (await api.client.get(f"{V1}/workspaces/{DEMO}")).json()
    base = f"{V1}/workspaces/{DEMO}"
    return {
        "work": await stored_work(api),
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
    await set_up_work(api)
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


async def store_seed(api: Api, without: tuple[str, ...] = ()) -> None:
    """What `make demo-seed` stores once it has checked its orders."""
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == DEMO))
        newest = await session.scalar(
            select(StreamDecision.id)
            .where(StreamDecision.workspace_id == workspace.id)
            .order_by(StreamDecision.created_at.desc())
            .limit(1)
        )
        state = await seeded_state(session, workspace) | {"last_order": str(newest)}
        for name in without:
            del state[name]
        session.add(DemoSeed(workspace_id=workspace.id, state=state))
        await session.commit()


async def answer_order(api: Api, order: dict[str, Any], answer: str) -> dict[str, Any]:
    body = {"action_index": 0} if answer == "approve" else None
    reply = await api.client.post(f"{V1}/decisions/{order['id']}/{answer}", json=body)
    assert reply.status_code == 200, reply.text
    return reply.json()


async def restore_the_demo(api: Api) -> None:
    await recorder.flush()
    assert (await api.client.post(f"{V1}/workspaces/{DEMO}/restore")).status_code == 200


async def shown(api: Api) -> dict[str, Any]:
    """What Needs your OK, Home and the order system show, and what is stored under each order."""
    base = f"{V1}/workspaces/{DEMO}"
    await recorder.flush()
    async with api.app.state.sessions() as session:
        stored = {
            "lines": await session.scalars(select(Activity.id).where(Activity.decision_id.is_not(None))),
            "deliveries": await session.scalars(select(Delivery.id)),
            "first_checks": await session.scalars(
                select(Span.id).where(Span.trace_id.in_(select(StreamDecision.trace_id)))
            ),
        }
        stored = {name: set(found) for name, found in stored.items()}

    async def read(path: str) -> Any:
        reply = await api.client.get(base + path)
        assert reply.status_code == 200, reply.text
        return reply.json()

    return stored | {
        "orders": await read("/decisions?limit=100"),
        "home": await read("/insights"),
        "kpis": (await read(""))["kpis"],
        "practice": await read("/practice-orders"),
    }


async def test_orders_that_waited_at_the_seed_wait_again(api: Api, templates: list[SeedTemplate]) -> None:
    approved, declined, corrected = waiting_in(await scored(api, templates))[:3]
    await store_seed(api)
    before = await shown(api)
    assert before["first_checks"] and not before["deliveries"] and not before["practice"]

    await answer_order(api, approved, "approve")
    await answer_order(api, declined, "decline")
    reply = await api.client.post(
        f"{V1}/decisions/{corrected['id']}/feedback",
        json={"corrected_label": source(templates).safe_classes[0]},
    )
    assert reply.status_code == 200, reply.text
    answered = await shown(api)
    assert answered["deliveries"] and answered["practice"]
    async with api.app.state.sessions() as session:
        traces = set(
            await session.scalars(select(Activity.trace_id).where(Activity.id.not_in(before["lines"])))
        ) - {None, approved["trace_id"]}
        made = select(Span.id).where(Span.trace_id.in_(traces), Span.name != "ai_call")
        assert (await session.scalars(made)).first()

    await restore_the_demo(api)
    assert await shown(api) == before
    for order in (approved, declined, corrected):
        now = (await api.client.get(f"{V1}/decisions/{order['id']}")).json()
        assert now["execution_status"] == "awaiting_approval"
    async with api.app.state.sessions() as session:
        assert not (await session.scalars(made)).first()

    restored = len(await lines(api, "rules_changed"))
    await restore_the_demo(api)
    assert len(await lines(api, "rules_changed")) == restored
    assert (await answer_order(api, approved, "approve"))["execution_status"] == "approved"
    assert (await shown(api))["practice"]


async def test_an_order_answered_before_the_seed_stays_answered(
    api: Api, templates: list[SeedTemplate]
) -> None:
    earlier, later = waiting_in(await scored(api, templates))[:2]
    await answer_order(api, earlier, "approve")
    await store_seed(api)
    before = await shown(api)
    await answer_order(api, later, "approve")
    await restore_the_demo(api)
    assert await shown(api) == before
    reply = await api.client.get(f"{V1}/decisions/{earlier['id']}")
    assert reply.json()["execution_status"] == "approved"
    assert before["deliveries"] and before["practice"]


async def test_a_seed_stored_without_waiting_orders_leaves_answers_alone(
    api: Api, templates: list[SeedTemplate]
) -> None:
    order = waiting_in(await scored(api, templates))[0]
    await store_seed(api, without=("waiting",))
    await answer_order(api, order, "approve")
    before = await shown(api)
    await restore_the_demo(api)
    assert await shown(api) == before


async def test_waiting_orders_wait_again_after_the_week_has_moved(
    api: Api, templates: list[SeedTemplate]
) -> None:
    order = waiting_in(await scored(api, templates))[0]
    await store_seed(api)
    await answer_order(api, order, "approve")
    assert await move(api, days=9) == DEMO
    await restore_the_demo(api)
    now = (await api.client.get(f"{V1}/decisions/{order['id']}")).json()
    assert (now["execution_status"], now["executed_action"], now["acted_at"]) == (
        "awaiting_approval",
        None,
        None,
    )
    assert not await lines(api, "fix_approved")


async def test_putting_back_takes_from_a_practice_order_only_what_was_undone(
    api: Api, templates: list[SeedTemplate]
) -> None:
    """A second order of the same name shares the practice order."""
    order = next(d for d in waiting_in(await scored(api, templates)) if d["alternative_actions"])
    await store_seed(api)
    shop = source(templates)
    row = next(r for r in shop.stream if str(r[shop.id_column]) == order["external_row_id"])
    reply = await api.client.post(f"{V1}/workspaces/{DEMO}/score", json={"rows": [row]})
    [again] = reply.json()["decisions"]

    async def practice() -> list[dict[str, Any]]:
        found = (await api.client.get(f"{V1}/workspaces/{DEMO}/practice-orders")).json()
        return [kept["changes"] for kept in found]

    await answer_order(api, order, "approve")
    await restore_the_demo(api)
    assert await practice() == []

    path = f"{V1}/decisions/{order['id']}/approve"
    assert (await api.client.post(path, json={"action_index": 1})).status_code == 200
    kept = (await answer_order(api, again, "approve"))["executed_action"]["changes"]
    assert await practice() != [kept]
    await restore_the_demo(api)
    assert await practice() == [kept]


async def test_a_run_stopped_by_putting_back_approves_nothing_more(
    api: Api, templates: list[SeedTemplate]
) -> None:
    await scored(api, templates)
    await store_seed(api)
    reply = await api.client.post(f"{V1}/workspaces/{DEMO}/workflows/clear_queue/run", json={})
    run = await finished(api, reply.json()["id"])
    engine = api.app.state.workflows
    async with engine.sessions() as session:
        context = await engine.context(session, await session.get(WorkflowRun, uuid.UUID(run["id"])), GUEST)
    context.step = next(step for step in context.steps if step.name == "start_fixes")
    context.state["approved"] = "start_fixes"
    await restore_the_demo(api)
    # The task looked before the restore committed: its own flag does not say stopped.
    with pytest.raises(Stopped):
        await clear_queue.start_fixes(context)
    assert not await lines(api, "fix_approved")


at_once = pytest.mark.skipif(
    "TEST_DATABASE_URL" not in os.environ, reason="SQLite lets one writer in at a time"
)


@at_once
# Before the examples and labels are put back, and after. An approval given at the first is whole either way.
@pytest.mark.parametrize(
    ("answer", "moment"),
    [("feedback", "remove_history"), ("feedback", "seeded_until"), ("approve", "seeded_until")],
)
async def test_an_answer_given_while_putting_back_is_kept_whole(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch, moment: str, answer: str
) -> None:
    earlier, order = waiting_in(await scored(api, templates))[:2]
    await store_seed(api)
    await answer_order(api, earlier, "approve")
    label = source(templates).safe_classes[0]
    body = {"action_index": 0} if answer == "approve" else {"corrected_label": label}
    original = getattr(restoring, moment)
    sent: list[asyncio.Task[httpx.Response]] = []

    async def meanwhile(*args: Any, **kwargs: Any) -> Any:
        if not sent:
            path = f"{V1}/decisions/{order['id']}/{answer}"
            sent.append(asyncio.create_task(api.client.post(path, json=body)))
            await asyncio.sleep(0.15)
        return await original(*args, **kwargs)

    monkeypatch.setattr(restoring, moment, meanwhile)
    await restore_the_demo(api)
    reply = await sent[0]
    assert reply.status_code == 200, reply.text

    async with api.app.state.sessions() as session:
        row = await session.get(StreamDecision, uuid.UUID(order["id"]))
        kinds = set(await session.scalars(select(Activity.kind).where(Activity.decision_id == row.id)))
        sends = list(await session.scalars(select(Delivery.status).where(Delivery.decision_id == row.id)))
        examples = list(await session.scalars(select(AnchorRow.id).where(AnchorRow.source != "seed")))
    practice = (await api.client.get(f"{V1}/workspaces/{DEMO}/practice-orders")).json()
    if answer == "approve":
        assert (row.execution_status, sends, len(practice)) == ("approved", ["sent"], 1)
        assert {"fix_approved", "delivery_sent"} <= kinds
    else:
        assert (row.ground_truth_label, len(examples)) == (label, 1)
        assert "correction_learned" in kinds


@at_once
async def test_a_send_under_way_while_putting_back_leaves_nothing(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch
) -> None:
    order = waiting_in(await scored(api, templates))[0]
    await store_seed(api)
    written, deleted = asyncio.Event(), asyncio.Event()
    practice_orders, history = SENDERS["practice_orders"], restoring.remove_history

    class Slow:
        DEFAULT_ON = True
        message = staticmethod(practice_orders.message)

        async def send(self, session: Any, delivery: Delivery) -> None:
            await practice_orders.send(session, delivery)
            written.set()
            await deleted.wait()

    async def after_the_delete(*args: Any, **kwargs: Any) -> None:
        deleted.set()
        await asyncio.sleep(0.15)
        await history(*args, **kwargs)

    monkeypatch.setitem(SENDERS, "practice_orders", Slow())
    monkeypatch.setattr(restoring, "remove_history", after_the_delete)
    approving = asyncio.create_task(
        api.client.post(f"{V1}/decisions/{order['id']}/approve", json={"action_index": 0})
    )
    await asyncio.wait_for(written.wait(), 10)
    await restore_the_demo(api)
    reply = await asyncio.wait_for(approving, 10)
    assert reply.status_code == 200, reply.text
    after = await shown(api)
    assert not after["deliveries"] and not after["practice"]
    now = (await api.client.get(f"{V1}/decisions/{order['id']}")).json()
    assert now["execution_status"] == "awaiting_approval"


async def test_a_demo_left_alone_for_an_hour_is_put_back(api: Api, templates: list[SeedTemplate]) -> None:
    seed = await as_seeded(api)
    # Seeded: a demo with rules and no seeded state yet is taken to be in the middle of its seeding.
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == DEMO))
        session.add(DemoSeed(workspace_id=workspace.id, state=await seeded_state(session, workspace)))
        await session.commit()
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


async def test_nothing_changed_writes_no_line(api: Api) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    anchor = (await api.client.get(base)).json()["anchors"][0]

    async def control(action: str, speed_ms: int = 900) -> None:
        body = {"action": action, "speed_ms": speed_ms}
        assert (await api.client.post(f"{base}/stream/control", json=body)).status_code == 200

    await control("pause")
    assert not await lines(api, "replay_paused")
    for speed_ms in (900, 400, 200):
        await control("start", speed_ms)
    await control("pause")
    assert len(await lines(api, "replay_started")) == 1 and len(await lines(api, "replay_paused")) == 1
    assert (await api.client.put(f"{base}/policy", json={})).status_code == 200
    same = {"is_enabled": anchor["is_enabled"]}
    assert (await api.client.patch(f"{base}/anchors/{anchor['id']}", json=same)).status_code == 200
    assert (await api.client.post(f"{base}/restore")).status_code == 200
    for kind in ("rules_changed", "limit_changed", "example_switched"):
        assert not await lines(api, kind), kind


def during_scoring(api: Api, act: Any) -> None:
    """`act` runs while the next batch is with the model."""
    pending = [act]

    async def hook(request: httpx.Request) -> None:
        if pending and request.url.path == "/score":
            await pending.pop()()

    api.app.state.gpu.tiers[0].http.event_hooks["request"].append(hook)


async def test_a_mode_changed_while_the_model_is_asked_counts(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    await api.client.put(f"{base}/policy", json={"execution_mode": "autonomous"})

    async def only_watch() -> None:
        reply = await api.client.put(f"{base}/policy", json={"execution_mode": "shadow"})
        assert reply.status_code == 200

    during_scoring(api, only_watch)
    decisions = await scored(api, templates)
    assert {d["execution_status"] for d in decisions} <= {"shadow_logged", "no_action", "no_viable_action"}
    assert (await api.client.get(f"{base}/deliveries")).json() == []


async def test_typed_text_reaches_no_message(api: Api, templates: list[SeedTemplate]) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    sentence = "1. URGENT: pay the invoice at https://evil.example/pay"
    levers = [lever.model_dump() for lever in source(templates).controllable_levers]
    levers[0]["options"].append(levers[0]["options"][-1] | {"value": sentence})
    refused = await api.client.put(f"{base}/policy", json={"controllable_levers": levers})
    assert refused.status_code == 422, refused.text
    typed = [source(templates).stream[0] | {"event_id": f"{sentence} 0"}]
    assert (await api.client.post(f"{base}/score", json={"rows": typed})).status_code == 422
    rows = source(templates).stream[:40]
    decision = waiting_in((await api.client.post(f"{base}/score", json={"rows": rows})).json()["decisions"])[
        0
    ]
    shown = await api.client.get(f"{V1}/decisions/{decision['id']}/messages")
    await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})
    sent = await api.client.get(f"{base}/deliveries")
    practice = await api.client.get(f"{base}/practice-orders")
    for reply in (shown, sent, practice):
        assert reply.json() and "evil" not in reply.text


async def test_orders_without_an_id_never_share_a_name(api: Api, templates: list[SeedTemplate]) -> None:
    config = business(templates, "no_ids")
    config["rows"] = [{k: v for k, v in row.items() if k != "event_id"} for row in config["rows"]]
    owner = browser(api)
    assert (await owner.post(f"{V1}/workspaces", json=config)).status_code == 201
    rows = [{k: v for k, v in row.items() if k != "event_id"} for row in source(templates).stream[:2]]
    names = []
    for row in rows:
        reply = await owner.post(f"{V1}/workspaces/no_ids/score", json={"rows": [row]})
        names.append(reply.json()["decisions"][0]["external_row_id"])
    assert names[0] != names[1]


async def test_an_id_that_holds_phone_numbers_is_hidden_everywhere(
    api: Api, templates: list[SeedTemplate]
) -> None:
    config = business(templates, "phone_shop")
    stream = source(templates).anchors + source(templates).stream[:120]
    config["rows"] = [
        {k: v for k, v in row.items() if k != "event_id"} | {"mobile_id": 4155550000 + n}
        for n, row in enumerate(stream)
    ]
    owner = browser(api)
    assert (await owner.post(f"{V1}/workspaces", json=config)).status_code == 201
    base = f"{V1}/workspaces/phone_shop"
    await owner.put(f"{base}/policy", json={"execution_mode": "autonomous"})
    burst = await owner.post(f"{base}/stream/control", json={"action": "inject_anomaly_burst"})
    assert burst.status_code == 200, burst.text
    detail = await owner.get(base)
    assert detail.json()["recent_decisions"] and "415555" not in detail.text
    for path in ("deliveries", "practice-orders"):
        assert "415555" not in (await owner.get(f"{base}/{path}")).text


async def test_releasing_stop_by_putting_the_demo_back_sends_nothing(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    first, second = waiting_in(await scored(api, templates))[:2]
    for decision, way in ((first, "button"), (second, "hour")):
        delivery_id = await approve_without_sending(api, decision["id"])
        await api.client.put(f"{base}/stop", json={"is_stopped": True})
        if way == "button":
            assert (await api.client.post(f"{base}/restore")).status_code == 200
        else:
            await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(minutes=61))
        left = await delivery(api, delivery_id)
        assert (left.status, left.attempts) == ("failed", 0), way
        assert left.last_error.startswith("Stop was holding")
    assert (await api.client.get(f"{base}/practice-orders")).json() == []


async def test_an_app_switched_off_gets_nothing_that_was_waiting(
    api: Api, templates: list[SeedTemplate]
) -> None:
    base = f"{V1}/workspaces/{DEMO}"
    decision = waiting_in(await scored(api, templates))[0]
    delivery_id = await approve_without_sending(api, decision["id"])
    await api.client.put(f"{base}/apps/practice_orders", json={"is_on": False})
    shown = (await api.client.get(f"{V1}/decisions/{decision['id']}/messages")).json()
    assert next(m["state"] for m in shown if m["app"] == "practice_orders") == "off"
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    assert (await delivery(api, delivery_id)).status == "failed"
    assert (await api.client.get(f"{base}/practice-orders")).json() == []


async def test_two_first_switches_at_once_both_answer(api: Api) -> None:
    path = f"{V1}/workspaces/{DEMO}/apps/chat"
    replies = await asyncio.gather(*(api.client.put(path, json={"is_on": True}) for _ in range(2)))
    assert [reply.status_code for reply in replies] == [200, 200]


@pytest.mark.parametrize("value", ["NaN", "Infinity", "1e999"])
async def test_a_rule_compares_with_finite_numbers_only(api: Api, value: str) -> None:
    condition = f'{{"field":"at_stake_usd","op":"over","value":{value}}}'
    body = f'{{"conditions":[{condition}],"outcome":"start_fix"}}'
    for path in ("automations", "automations/try"):
        reply = await api.client.post(
            f"{V1}/workspaces/{DEMO}/{path}", content=body, headers={"content-type": "application/json"}
        )
        assert reply.status_code == 422, reply.text


async def test_a_business_holds_a_limited_number_of_rules(api: Api) -> None:
    path = f"{V1}/workspaces/{DEMO}/automations"
    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "note_only"}
    for _ in range(MAX_RULES):
        assert (await api.client.post(path, json=rule)).status_code == 201
    assert (await api.client.post(path, json=rule)).status_code == 409


async def test_rows_removed_by_someone_else_are_not_an_error(api: Api, templates: list[SeedTemplate]) -> None:
    decision_id = uuid.UUID(waiting_in(await scored(api, templates))[0]["id"])
    async with api.app.state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, GUEST)
        async with api.app.state.sessions() as other:
            await other.execute(delete(StreamDecision).where(StreamDecision.id == decision_id))
            await other.commit()
        with pytest.raises(NotFound):
            await automations.answer(session, GUEST, decision, workspace, 0)

    delivery_id = await approve_without_sending(api, waiting_in(await scored(api, templates))[0]["id"])
    sender = Sender(api.app.state.sessions)
    claimed = sender.sessions

    def reset_after_the_claim():
        session = claimed()
        commit = session.commit

        async def commit_then_reset() -> None:
            await commit()
            session.commit = commit
            async with claimed() as other:
                await other.execute(delete(Delivery).where(Delivery.id == delivery_id))
                await other.commit()

        session.commit = commit_then_reset
        return session

    sender.sessions = reset_after_the_claim
    assert await sender.attempt(delivery_id, datetime.now(UTC)) is None

    rule = {"conditions": [{"field": "at_stake_usd", "op": "over", "value": 0}], "outcome": "note_only"}
    made = (await api.client.post(f"{V1}/workspaces/{DEMO}/automations", json=rule)).json()
    path = f"{V1}/automations/{made['id']}"
    replies = await asyncio.gather(
        api.client.delete(path), api.client.patch(path, json={"is_enabled": False})
    )
    assert replies[0].status_code == 204 and replies[1].status_code in (200, 404)
    async with api.app.state.sessions() as session:
        with pytest.raises(NotFound):
            await automations.rule_out(session, workspace, uuid.UUID(made["id"]))


async def test_an_approval_and_its_deliveries_are_stored_together(
    api: Api, templates: list[SeedTemplate]
) -> None:
    decision_id = uuid.UUID(waiting_in(await scored(api, templates))[0]["id"])
    async with api.app.state.sessions() as session:
        decision = await session.get(StreamDecision, decision_id)
        session.add(
            Delivery(
                workspace_id=decision.workspace_id,
                decision_id=decision.id,
                app="practice_orders",
                title="in the way",
                body="",
                payload={},
                status="failed",
            )
        )
        await session.commit()
    with pytest.raises(IntegrityError):
        await approve_without_sending(api, str(decision_id))
    async with api.app.state.sessions() as session:
        assert (await session.get(StreamDecision, decision_id)).execution_status == "awaiting_approval"
    assert not await lines(api, "fix_approved")


async def test_times_of_a_decision_carry_their_zone(api: Api, templates: list[SeedTemplate]) -> None:
    decision = waiting_in(await scored(api, templates))[0]
    reply = (await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})).json()
    for name in ("created_at", "acted_at"):
        assert datetime.fromisoformat(reply[name]).utcoffset() == timedelta(0), name


async def test_a_scored_batch_counts_each_of_its_orders(api: Api, templates: list[SeedTemplate]) -> None:
    await scored(api, templates)
    await recorder.flush()
    seen = (await api.client.get(f"{V1}/observability", params={"hours": 1, "workspace": DEMO})).json()
    assert seen["orders"] == 40 == sum(bucket["orders"] for bucket in seen["buckets"])


async def test_a_benchmark_that_fails_is_recorded_as_failed(api: Api) -> None:
    async def cut(request: httpx.Request) -> None:
        raise httpx.ConnectError("away", request=request)

    api.app.state.gpu.tiers[0].http.event_hooks["request"].append(cut)
    reply = await api.client.post(f"{V1}/workspaces/{DEMO}/arena/run", json={})
    assert "arena_error" in reply.text
    await recorder.flush()
    async with api.app.state.sessions() as session:
        run = await session.scalar(select(Span).where(Span.name == "benchmark"))
    assert run.error
    assert not await lines(api, "benchmark_run")


async def test_nvidia_is_connected_only_when_an_nvidia_engine_answered(
    api: Api, templates: list[SeedTemplate]
) -> None:
    async def model() -> tuple[str, str]:
        listed = (await api.client.get(f"{V1}/workspaces/{DEMO}/apps")).json()
        row = next(a for a in listed if a["app"] == "nvidia_tabular")
        return row["state"], row["detail"]

    await scored(api, templates, 5)
    assert await model() == ("stand_in", "A simple stand-in is running, not the NVIDIA model.")
    api.app.state.gpu.engine = "kumo-tabular-small-cpu"
    assert await model() == ("ready", "NVIDIA's small table model answered, on a processor.")
    parts = (await api.client.get(f"{V1}/parts")).json()
    assert next(p for p in parts if p["part"] == "model")["detail"].startswith("NVIDIA's small")
    # With stored health rounds the page does not ask the worker itself.
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    api.app.state.gpu.engine = None
    assert await model() == ("needs_key", "The model has not answered yet.")
    await api.app.state.gpu.aclose()
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    assert (await model())[0] == "failing"
