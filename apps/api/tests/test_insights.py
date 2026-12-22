"""The figures behind the charts: properties of the arithmetic, and the route over real decisions."""

import math
import time
import uuid
from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy import select, update

from app.models.entities import AnchorRow, StreamDecision, Workspace, WorkspaceRow
from app.schemas.seed import SeedTemplate
from app.services.insights import FINE, Order, insights, problem_of, summarise, usual_values
from app.services.scoring import next_decided_at
from app.services.workshop.pool import collect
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
    stages = [link.target for link in summarise(made, COLUMNS, []).flow if link.source == "arrived"]
    assert all(into[name] == out[name] for name in stages)
    for status in {order.status for order in made}:
        ended = [order for order in made if order.status == status]
        assert into[status] == [len(ended), sum(round(order.at_stake_usd * 100) for order in ended)]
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
    assert sum(bin.orders for bin in figures.certainty) == len(made)
    assert sum(bin.known for bin in figures.certainty) == known
    assert all(bin.right is None or bin.right <= bin.known <= bin.orders for bin in figures.certainty)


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
    fine=st.lists(
        st.tuples(rows, st.just("legit"), st.sampled_from(["seed", "upload", "confirm", "validation"]))
    ),
    ignored=st.lists(
        st.one_of(
            st.tuples(rows, st.sampled_from(["fraud", None]), st.sampled_from(["seed", "validation"])),
            st.tuples(rows, st.just("legit"), st.just("override")),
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


def order(number: int, **given_values: Any) -> Order:
    plain = {
        "decision_id": uuid.UUID(int=number),
        "external_row_id": str(number),
        "created_at": datetime(2026, 1, 1, tzinfo=UTC) + timedelta(seconds=number),
        "status": "no_action",
        "problem": FINE,
        "predicted_class": "legit",
        "certainty": 0.95,
        "chance_bad": 0.1,
        "unusual_score": 0.2,
        "at_stake_usd": 10.0,
        "check_ms": 5.0,
    }
    return Order(**plain | given_values)


def test_every_figure_of_a_small_list_written_out() -> None:
    hold = {"changes": {"hold": 15}, "delta_ev_usd": 40.0, "total_cost_usd": 3.0}
    dearer = {"changes": {"hold": 15}, "delta_ev_usd": 20.0, "total_cost_usd": 5.0}
    check = {"changes": {"check": "3ds"}, "delta_ev_usd": 7.0, "total_cost_usd": 1.0}
    fraud = {"problem": "fraud", "predicted_class": "fraud", "certainty": 0.55, "at_stake_usd": 100.0}
    figures = summarise(
        [
            order(1, status="approved", best_fix=hold, executed_action=hold, truth="fraud", **fraud),
            order(2, status="awaiting_approval", best_fix=dearer, **fraud),
            order(3, status="approved", best_fix=hold, executed_action=check, truth="legit", **fraud),
            order(4, values={"tier": "vip"}),
        ],
        COLUMNS,
        [],
    )

    [stat] = figures.problems
    assert (stat.problem, stat.orders, stat.at_stake_usd, stat.waiting, stat.acted) == (
        "fraud",
        3,
        300.0,
        1,
        2,
    )
    assert (stat.worth_usd, stat.average_certainty) == (47.0, pytest.approx(0.55))
    assert [(f.changes, f.suggested, f.acted, f.worth_usd, f.cost_usd) for f in figures.fixes] == [
        ({"hold": 15}, 3, 1, pytest.approx(100 / 3), pytest.approx(11 / 3)),
        ({"check": "3ds"}, 0, 1, 7.0, 1.0),
    ]
    assert [(p.worth_usd, p.cost_usd, p.chance_bad) for p in figures.points] == [
        (40.0, 3.0, 0.1),
        (20.0, 5.0, 0.1),
        (7.0, 1.0, 0.1),
        (None, None, 0.1),
    ]
    filled = {b.from_share: (b.orders, b.known, b.right) for b in figures.certainty if b.orders}
    assert filled == {0.5: (3, 2, 1), 0.9: (1, 0, 0)}
    assert [(v.value, v.orders, v.problems) for v in figures.values] == [
        ("not given", 3, {"fraud": 3}),
        ("vip", 1, {}),
    ]


def test_the_usual_range_is_the_tenth_to_the_ninetieth_percentile() -> None:
    examples = [({"amount": number}, "legit", "seed") for number in range(1, 21)]
    [(shape, value)] = usual_values(examples, ["legit"], {"amount": "numeric"})
    assert (shape.low, shape.middle, shape.high, value) == (2, 10, 18, 10)


async def test_usual_reads_switched_on_examples_and_checked_rows_of_this_business(
    api: Api, templates: list[SeedTemplate]
) -> None:
    source = next(template for template in templates if template.slug == FINTECH)
    await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": source.stream[:1]})
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == FINTECH))
        other = await session.scalar(select(Workspace).where(Workspace.slug != FINTECH))
        # None of these may count: switched-off examples, exam rows, another business's rows.
        await session.execute(
            update(AnchorRow).where(AnchorRow.workspace_id == workspace.id).values(is_enabled=False)
        )
        huge = {"cart_total_usd": 1e9, "account_tier": "nobody"}
        await session.execute(
            update(WorkspaceRow)
            .where(WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split != "validation")
            .values(masked_payload=huge, ground_truth_label=source.safe_classes[0])
        )
        session.add_all(
            AnchorRow(
                workspace_id=other.id,
                row_payload=huge,
                assigned_label=source.safe_classes[0],
                source="seed",
            )
            for _ in range(500)
        )
        await session.commit()

    fine = [row for row in source.validation if row[source.target_column] in source.safe_classes]
    amounts = sorted(row["cart_total_usd"] for row in fine)
    reply = (await api.client.get(f"{V1}/workspaces/{FINTECH}/insights")).json()
    usual = {entry["column"]: entry for entry in reply["usual"]}
    nearest = [amounts[math.ceil(share * len(amounts)) - 1] for share in (0.1, 0.5, 0.9)]
    assert [usual["cart_total_usd"][key] for key in ("low", "middle", "high")] == nearest
    tiers = Counter(row["account_tier"] for row in fine)
    assert tiers[usual["account_tier"]["commonest"]] == max(tiers.values())


async def test_each_business_counts_only_its_own_orders(api: Api, templates: list[SeedTemplate]) -> None:
    for slug, count in ((FINTECH, 3), ("supply_chain_tariff", 5)):
        source = next(template for template in templates if template.slug == slug)
        await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": source.stream[:count]})
    for slug, count in ((FINTECH, 3), ("supply_chain_tariff", 5)):
        path = f"{V1}/workspaces/{slug}"
        figures = (await api.client.get(f"{path}/insights")).json()
        [totals] = (await api.client.get(f"{path}/query/totals")).json()["rows"]
        assert figures["orders"] == totals["orders"] == count
        stored = (await api.client.get(path)).json()["recent_decisions"]
        chances = {decision["id"]: 1 - decision["p_safe"] for decision in stored}
        assert {p["decision_id"]: p["chance_bad"] for p in figures["points"]} == pytest.approx(chances)


async def test_an_alternative_that_was_started_is_counted_as_that_fix(
    api: Api, templates: list[SeedTemplate]
) -> None:
    source = next(template for template in templates if template.slug == FINTECH)
    path = f"{V1}/workspaces/{FINTECH}"
    scored = (await api.client.post(f"{path}/score", json={"rows": source.stream[:40]})).json()
    waiting = next(
        d
        for d in scored["decisions"]
        if d["execution_status"] == "awaiting_approval" and d["alternative_actions"]
    )
    approved = await api.client.post(f"{V1}/decisions/{waiting['id']}/approve", json={"action_index": 1})
    assert approved.status_code == 200, approved.text
    started = approved.json()["executed_action"]

    figures = (await api.client.get(f"{path}/insights")).json()
    assert [f["changes"] for f in figures["fixes"] if f["acted"]] == [started["changes"]]
    assert sum(f["acted"] for f in figures["fixes"]) == 1
    reply = await api.client.get(
        f"{path}/query/breakdown", params={"group_by": "fix", "measure": "worth_usd"}
    )
    name = ", ".join(f"{column} = {value}" for column, value in sorted(started["changes"].items()))
    worth = {group["group"]: group["value"] for group in reply.json()["rows"] if group["value"]}
    assert worth == {name: pytest.approx(started["delta_ev_usd"])}


async def test_a_huge_order_breaks_no_figure(api: Api, templates: list[SeedTemplate]) -> None:
    source = next(template for template in templates if template.slug == FINTECH)
    path = f"{V1}/workspaces/{FINTECH}"
    risky = [row for row in source.stream if row[source.target_column] not in source.safe_classes][:3]
    rows = [
        row | {"cart_total_usd": amount} for row, amount in zip(risky, [1e307, 1.7e308, 1.7e308], strict=True)
    ]
    scored = await api.client.post(f"{path}/score", json={"rows": rows})
    assert scored.status_code == 200, scored.text
    for decision in scored.json()["decisions"]:
        if decision["execution_status"] == "awaiting_approval":
            await api.client.post(f"{V1}/decisions/{decision['id']}/approve", json={})
    calls = ["insights", "query/totals", "query/orders?sort=worth_usd", "query/trend?measure=worth_usd"]
    calls += [f"query/breakdown?group_by=fix&measure={m}" for m in ("at_stake_usd", "cost_usd", "worth_usd")]
    for call in calls:
        assert (await api.client.get(f"{path}/{call}")).status_code == 200, call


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


async def test_an_ending_counts_once_the_order_is_a_day_old_or_a_person_answered(api: Api) -> None:
    for _ in range(12):
        await api.app.state.streams.step(FINTECH)
    newest = (await api.client.get(f"{V1}/workspaces/{FINTECH}/decisions")).json()["decisions"][0]
    answer = {"corrected_label": "legitimate"}

    async def known() -> tuple[int, int]:
        figures = (await api.client.get(f"{V1}/workspaces/{FINTECH}/insights")).json()
        return figures["known_outcomes"], sum(bin["known"] for bin in figures["certainty"])

    assert await known() == (0, 0)
    assert (await api.client.post(f"{V1}/decisions/{newest['id']}/feedback", json=answer)).status_code == 200
    assert await known() == (1, 1)

    async with api.app.state.sessions() as session:
        await session.execute(update(StreamDecision).values(created_at=datetime.now(UTC) - timedelta(days=2)))
        await session.commit()
    assert await known() == (12, 12)

    # A business with no endings at all: only what a person said is known, and nothing is right or wrong.
    async with api.app.state.sessions() as session:
        await session.execute(update(WorkspaceRow).values(ground_truth_label=None))
        await session.execute(update(StreamDecision).values(ground_truth_label=None))
        await session.commit()
    figures = (await api.client.get(f"{V1}/workspaces/{FINTECH}/insights")).json()
    assert figures["known_outcomes"] == 0
    assert all(bin["known"] == 0 and bin["right"] is None for bin in figures["certainty"])


async def test_an_ending_is_known_from_one_day_on_and_only_for_the_row_itself(api: Api) -> None:
    for _ in range(3):
        await api.app.state.streams.step(FINTECH)
    now = datetime(2026, 3, 10, 12, tzinfo=UTC)
    day = timedelta(days=1)
    async with api.app.state.sessions() as session:
        young, old, other = await session.scalars(
            select(StreamDecision).order_by(StreamDecision.external_row_id)
        )
        young.created_at, old.created_at = now - day + timedelta(minutes=1), now - day - timedelta(minutes=1)
        # Checked by hand under a replayed order's name, with other values: another order.
        other.created_at, other.masked_payload = old.created_at, other.masked_payload | {"hand": "checked"}
        await session.commit()
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == FINTECH))
        assert (await insights(session, workspace, now)).known_outcomes == 1
        assert (await insights(session, workspace, now + day)).known_outcomes == 2
        collected = await collect(session, workspace, await active_policy(session, workspace))
        stored = dict((await session.execute(select(WorkspaceRow.id, WorkspaceRow.external_row_id))).all())
    learned = {stored.get(uuid.UUID(r.source_id)) for r in collected.rows if r.origin == "known_outcome"}
    assert {young.external_row_id, old.external_row_id} <= learned
    assert other.external_row_id not in learned
