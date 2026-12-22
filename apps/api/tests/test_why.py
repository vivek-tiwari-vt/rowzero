""" "Why": each value made usual on its own, re-scored by the fallback engine in one batch."""

from typing import Any

import pytest
from sqlalchemy import func, select

from app.models.entities import Activity, AnchorRow, StreamDecision
from app.schemas.seed import SeedTemplate
from conftest import Api

V1 = "/api/v1"


def example(templates: list[SeedTemplate], slug: str) -> SeedTemplate:
    return next(template for template in templates if template.slug == slug)


async def stored(api: Api) -> list[int]:
    async with api.app.state.sessions() as session:
        return [
            await session.scalar(select(func.count()).select_from(table))
            for table in (StreamDecision, AnchorRow, Activity)
        ]


async def usual_row(api: Api, slug: str, row: dict[str, Any]) -> dict[str, Any]:
    """`row` with every value the model reads set to the usual one."""
    await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": [row]})
    usual = (await api.client.get(f"{V1}/workspaces/{slug}/insights")).json()["usual"]
    return row | {
        entry["column"]: entry["commonest"] if entry["middle"] is None else entry["middle"] for entry in usual
    }


async def test_setting_nothing_changes_nothing(api: Api, templates: list[SeedTemplate]) -> None:
    slug = "fintech_checkout"
    row = await usual_row(api, slug, example(templates, slug).stream[0])
    before = await stored(api)
    reply = await api.client.post(f"{V1}/workspaces/{slug}/why", json={"row": row})
    assert reply.status_code == 200, reply.text
    assert reply.json()["reasons"] == []
    what_if = await api.client.post(f"{V1}/workspaces/{slug}/what-if", json={"row": row})
    assert reply.json()["chance_bad"] == pytest.approx(1 - what_if.json()["baseline"]["p_safe"])
    assert await stored(api) == before


async def test_reasons_are_sorted_and_name_only_what_the_model_reads(
    api: Api, templates: list[SeedTemplate]
) -> None:
    never = {
        "fintech_checkout": {"event_id", "customer_email", "analyst_context_note", "ground_truth_label"},
        "supply_chain_tariff": {
            "shipment_id",
            "customs_bulletin_note",
            "expected_delay_hrs",
            "ground_truth_label",
        },
    }
    for slug, hidden in never.items():
        source = example(templates, slug)
        odd = next(row for row in source.stream if row["ground_truth_label"] not in source.safe_classes)
        before = await stored(api)
        reply = await api.client.post(f"{V1}/workspaces/{slug}/why", json={"row": odd})
        assert reply.status_code == 200, reply.text
        reasons = reply.json()["reasons"]
        assert reasons
        chances = [reason["chance_bad_if_usual"] for reason in reasons]
        assert chances == sorted(chances)
        assert all(reason["value"] != reason["usual"] for reason in reasons)
        assert not hidden & {reason["column"] for reason in reasons}
        assert await stored(api) == before


async def chance_bad(api: Api, slug: str, row: dict[str, Any]) -> float:
    reply = await api.client.post(f"{V1}/workspaces/{slug}/what-if", json={"row": row})
    return 1 - reply.json()["baseline"]["p_safe"]


async def test_a_reason_is_a_real_rescore_of_the_masked_order(
    api: Api, templates: list[SeedTemplate]
) -> None:
    slug = "fintech_checkout"
    row = example(templates, slug).stream[0] | {"account_tier": "jo@shop.test"}
    limiter = api.app.state.score_limiter
    reply = await api.client.post(f"{V1}/workspaces/{slug}/why", json={"row": row})
    assert sum(len(hits) for hits in limiter.hits.values()) == 1, "one unit of the scores limit"
    assert reply.status_code == 200, reply.text
    assert "jo@shop.test" not in reply.text
    reasons = {reason["column"]: reason for reason in reply.json()["reasons"]}
    assert reasons["account_tier"]["value"] != reasons["account_tier"]["usual"]
    for reason in list(reasons.values())[:3]:
        swapped = await chance_bad(api, slug, row | {reason["column"]: reason["usual"]})
        assert reason["chance_bad_if_usual"] == pytest.approx(swapped)


async def test_true_and_false_columns_are_rescored_as_themselves(api: Api) -> None:
    rows = [
        {
            "ref": f"r-{number}",
            "amount": 10.0 + number % 7,
            "is_gift": number % 2 == 0,
            "kind": "ab"[number % 3 % 2],
            "result": "good" if number % 2 == 0 else "bad",
        }
        for number in range(60)
    ]
    created = await api.client.post(
        f"{V1}/workspaces",
        json={
            "slug": "gift_shop",
            "name": "Gift shop",
            "target_column": "result",
            "value_at_risk_column": "amount",
            "natural_language_policy": "Hold bad orders.",
            "class_descriptions": {"good": "fine", "bad": "not fine"},
            "safe_classes": ["good"],
            "rows": rows,
        },
    )
    assert created.status_code == 201, created.text
    slug = created.json()["workspace"]["slug"]
    row = {"ref": "q", "amount": 12.0, "is_gift": False, "kind": "a"}
    reply = await api.client.post(f"{V1}/workspaces/{slug}/why", json={"row": row})
    reason = next(r for r in reply.json()["reasons"] if r["column"] == "is_gift")
    assert (reason["value"], reason["usual"]) == ("false", "true")
    swapped = await chance_bad(api, slug, row | {"is_gift": True})
    assert reason["chance_bad_if_usual"] == pytest.approx(swapped)
    assert swapped != pytest.approx(await chance_bad(api, slug, row))
