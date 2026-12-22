"""The figures behind the charts: properties of the arithmetic, and the route over real decisions."""

import time
import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select

from app.models.entities import StreamDecision, Workspace
from app.schemas.seed import SeedTemplate
from app.services.insights import FINE, Order, problem_of, summarise, usual_values
from app.services.scoring import next_decided_at
from app.services.workspaces import EXECUTED, active_policy
from conftest import Api

V1 = "/api/v1"
FINTECH = "fintech_checkout"
STATUSES = ("no_viable_action", "shadow_logged", "awaiting_approval", "auto_executed", "approved", "declined")
COLUMNS = {"tier": "categorical", "amount": "numeric"}


@st.composite
def orders(draw: st.DrawFn) -> list[Order]:
    made = []
    for number in range(draw(st.integers(0, 70))):
        flagged = draw(st.booleans())
        status = draw(st.sampled_from(STATUSES)) if flagged else "no_action"
        fix = None
        if flagged and status != "no_viable_action":
            fix = {
                "changes": {"hold": draw(st.sampled_from([0, 15]))},
                "delta_ev_usd": draw(st.floats(0.01, 1e6)),
                "total_cost_usd": draw(st.floats(0, 1e4)),
            }
        made.append(
            Order(
                decision_id=uuid.UUID(int=number),
                external_row_id=str(number),
                created_at=datetime(2026, 1, 1, tzinfo=UTC) + timedelta(seconds=number),
                status=status,
                problem=draw(st.sampled_from(["fraud", "abuse"])) if flagged else FINE,
                predicted_class="fraud",
                certainty=draw(st.floats(0, 1)),
                chance_bad=draw(st.floats(0, 1)),
                unusual_score=0.1,
                at_stake_usd=draw(st.integers(0, 10**10)) / 100,
                check_ms=5.0,
                best_fix=fix,
                executed_action=fix if status in EXECUTED else None,
                truth=draw(st.sampled_from([None, "fraud", "legit"])),
                values={"tier": draw(st.sampled_from([None, "new", "vip"]))},
            )
        )
    return made


@given(orders())
def test_what_flows_into_a_stage_flows_out(made: list[Order]) -> None:
    into: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    out: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for link in summarise(made, COLUMNS, []).flow:
        for totals in (into[link.target], out[link.source]):
            totals[0] += link.orders
            totals[1] += round(link.at_stake_usd * 100)
    stages = [name for name in out if name != "arrived"]
    assert all(into[name] == out[name] for name in stages)
    assert out["arrived"][0] == len(made)
    assert out["arrived"][1] == sum(round(order.at_stake_usd * 100) for order in made)


@given(orders())
def test_shares_add_to_one_and_worth_only_grows(made: list[Order]) -> None:
    figures = summarise(made, COLUMNS, [])
    counted = sum(share.orders for share in figures.values if share.column == "tier")
    assert counted == len(made) == len(figures.points)
    assert sum(batch.last - batch.first + 1 for batch in figures.batches) == len(made)
    assert sum(sum(batch.by_status.values()) for batch in figures.batches) == len(made)
    flagged = sum(order.problem != FINE for order in made)
    assert sum(stat.orders for stat in figures.problems) == flagged
    assert sum(sum(stat.recent) for stat in figures.problems) == flagged
    curve = [batch.worth_so_far_usd for batch in figures.batches]
    assert curve == sorted(curve)
    total = sum(order.executed_action["delta_ev_usd"] for order in made if order.executed_action)
    assert (curve[-1] if curve else 0) == pytest.approx(total)
    known = sum(order.truth is not None for order in made)
    assert sum(bin.orders for bin in figures.certainty) == (known or len(made))
    assert all(bin.right is None or bin.right <= bin.orders for bin in figures.certainty)


def test_no_orders_give_zeros_and_empty_lists() -> None:
    figures = summarise([], COLUMNS, [])
    assert figures.orders == figures.known_outcomes == 0
    assert figures.first_at is figures.last_at is None
    assert not any(
        [figures.flow, figures.problems, figures.fixes, figures.points, figures.batches, figures.values]
    )
    assert figures.certainty == []


def test_a_flagged_order_with_a_fine_top_answer_counts_under_its_likeliest_problem() -> None:
    chances = {"legit": 0.5, "fraud": 0.3, "abuse": 0.2}
    assert problem_of("awaiting_approval", "legit", chances, ["legit"]) == "fraud"
    assert problem_of("no_action", "legit", chances, ["legit"]) == FINE


rows = st.fixed_dictionaries(
    {"amount": st.one_of(st.none(), st.integers(-1000, 1000)), "tier": st.sampled_from(["new", "vip"])}
)


@given(
    fine=st.lists(st.tuples(rows, st.just("legit"), st.sampled_from(["seed", "upload", "validation"]))),
    ignored=st.lists(
        st.one_of(
            st.tuples(rows, st.sampled_from(["fraud", None]), st.sampled_from(["seed", "validation"])),
            st.tuples(rows, st.just("legit"), st.sampled_from(["confirm", "override"])),
        )
    ),
)
def test_usual_ignores_problem_corrected_and_unlabelled_rows(fine: list, ignored: list) -> None:
    found = usual_values(fine + ignored, ["legit"], COLUMNS)
    assert found == usual_values(fine, ["legit"], COLUMNS)
    for shape, value in found:
        if shape.column == "amount":
            assert shape.low <= shape.middle <= shape.high and value == shape.middle


async def test_the_figures_agree_with_the_totals_the_app_reports(
    api: Api, templates: list[SeedTemplate]
) -> None:
    source = next(template for template in templates if template.slug == FINTECH)
    path = f"{V1}/workspaces/{FINTECH}"
    empty = (await api.client.get(f"{path}/insights")).json()
    assert empty["orders"] == 0 and empty["points"] == empty["flow"] == empty["usual"] == []

    scored = (await api.client.post(f"{path}/score", json={"rows": source.stream[:40]})).json()
    waiting = [d for d in scored["decisions"] if d["execution_status"] == "awaiting_approval"]
    for decision in waiting[:3]:
        assert (await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})).status_code == 200

    figures = (await api.client.get(f"{path}/insights")).json()
    kpis = (await api.client.get(path)).json()["kpis"]
    assert figures["orders"] == kpis["rows_scored"] == 40
    assert figures["batches"][-1]["worth_so_far_usd"] == pytest.approx(kpis["net_value_saved_usd"])
    assert kpis["net_value_saved_usd"] > 0
    assert sum(stat["orders"] for stat in figures["problems"]) == kpis["risky_rows"]
    assert sum(stat["acted"] for stat in figures["problems"]) == kpis["actions_executed"] == 3
    assert figures["first_at"].endswith("Z") and figures["points"][0]["created_at"].endswith("Z")
    columns = {entry["column"] for key in ("usual", "values") for entry in figures[key]}
    assert "account_tier" in columns
    assert not columns & {"event_id", "customer_email", "analyst_context_note", "ground_truth_label"}


async def test_two_thousand_orders(api: Api) -> None:
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == FINTECH))
        policy = await active_policy(session, workspace)
        fix = {"changes": {"fulfillment_hold_mins": 15}, "delta_ev_usd": 40.0, "total_cost_usd": 3.0}
        session.add_all(
            StreamDecision(
                workspace_id=workspace.id,
                policy_id=policy.id,
                created_at=next_decided_at(),
                external_row_id=f"o-{number}",
                masked_payload={"account_tier": "new", "cart_total_usd": 120.5},
                predicted_class=policy.safe_classes[0],
                class_probabilities={policy.safe_classes[0]: 0.9, "other": 0.1},
                p_safe=0.9,
                ood_score=0.2,
                is_ood=False,
                value_at_risk_usd=120.5,
                recommended_action=fix if number % 4 == 0 else None,
                alternative_actions=[],
                execution_status="awaiting_approval" if number % 4 == 0 else "no_action",
                gpu_latency_ms=4.0,
                engine_used="test",
            )
            for number in range(2000)
        )
        await session.commit()
    started = time.perf_counter()
    reply = await api.client.get(f"{V1}/workspaces/{FINTECH}/insights")
    print(f"\ninsights over 2,000 orders: {(time.perf_counter() - started) * 1000:.0f} ms")  # noqa: T201
    assert reply.status_code == 200 and reply.json()["orders"] == 2000
