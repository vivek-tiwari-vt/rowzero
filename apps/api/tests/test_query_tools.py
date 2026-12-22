"""The read-only tools of written screens, over real decisions."""

from typing import Any

from app.schemas.seed import SeedTemplate
from conftest import Api

V1 = "/api/v1"
SLUG = "fintech_checkout"
PATH = f"{V1}/workspaces/{SLUG}"


async def rows(api: Api, tool: str, **params: Any) -> list[dict[str, Any]]:
    reply = await api.client.get(f"{PATH}/query/{tool}", params=params)
    assert reply.status_code == 200, reply.text
    return reply.json()["rows"]


async def test_every_tool_reads_the_same_decisions(api: Api, templates: list[SeedTemplate]) -> None:
    source = next(template for template in templates if template.slug == SLUG)
    assert (await rows(api, "totals"))[0] == {
        "orders": 0,
        "at_stake_usd": 0,
        "worth_usd": 0,
        "cost_usd": 0,
        "certainty": None,
        "check_ms": None,
    }
    assert await rows(api, "trend") == await rows(api, "breakdown") == await rows(api, "orders") == []
    await api.client.post(f"{PATH}/score", json={"rows": source.stream[:40]})

    [totals] = await rows(api, "totals")
    assert totals["orders"] == 40
    for group_by in ("problem", "status", "fix"):
        groups = await rows(api, "breakdown", group_by=group_by)
        assert sum(group["orders"] for group in groups) == 40
    tiers = await rows(api, "breakdown", group_by="column", column="account_tier", measure="at_stake_usd")
    assert round(sum(tier["value"] for tier in tiers), 2) == totals["at_stake_usd"]
    assert [tier["value"] for tier in tiers] == sorted((tier["value"] for tier in tiers), reverse=True)

    trend = await rows(api, "trend", points=4, status="awaiting_approval")
    waiting = await rows(api, "totals", status="awaiting_approval")
    assert sum(run["value"] for run in trend) == waiting[0]["orders"] > 0

    top = await rows(api, "orders", sort="at_stake_usd", limit=5, min_at_stake_usd=1)
    assert len(top) == 5
    assert [order["at_stake_usd"] for order in top] == sorted(
        (order["at_stake_usd"] for order in top), reverse=True
    )
    best = await rows(api, "orders", sort="worth_usd", limit=50)
    worths = [order["worth_usd"] for order in best]
    assert worths == sorted(worths, key=lambda worth: (worth is not None, worth or 0), reverse=True)

    assert {"api_request"} <= {step["name"] for step in await rows(api, "steps", hours=1)}


async def test_bad_calls_name_what_is_wrong(api: Api) -> None:
    assert (await api.client.get(f"{PATH}/query/sql")).status_code == 404
    wrong = {
        "orders?limit=500": "limit",
        "orders?order_by=x": "order_by",
        "trend?points=1": "points",
        "totals?status=lost": "status",
        "steps?hours=0": "hours",
        "breakdown?group_by=column": "column",
        "breakdown?group_by=column&column=customer_email": "column",
        "breakdown?group_by=column&column=event_id": "column",
        "breakdown?column=nothing%27%3B--": "column",
    }
    for call, field in wrong.items():
        reply = await api.client.get(f"{PATH}/query/{call}")
        assert reply.status_code == 422, f"{call}: {reply.text}"
        detail = reply.json()["detail"]
        named = detail.split(":")[0] if isinstance(detail, str) else detail[0]["loc"][0]
        assert named == field, call
