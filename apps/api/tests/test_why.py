""" "Why": each value made usual on its own, re-scored by the fallback engine in one batch."""

from typing import Any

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
    assert reply.json()["chance_bad"] == 1 - what_if.json()["baseline"]["p_safe"]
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
