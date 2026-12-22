"""The read-only tools of written screens, over real decisions."""

import asyncio
from typing import Any

import pytest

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
    found = (await api.client.get(f"{PATH}/insights")).json()["problems"]
    assert sum(problem["at_stake_usd"] for problem in found) == pytest.approx(totals["at_stake_usd"])
    assert totals["at_stake_usd"] > 0 and (await rows(api, "totals", problem="fine"))[0]["at_stake_usd"] == 0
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

    steps = {step["name"] for step in await rows(api, "steps", hours=1)}
    assert {"check_order", "ask_model", "check_limits", "save"} <= steps


async def test_every_parameter_changes_the_answer(api: Api, templates: list[SeedTemplate]) -> None:
    source = next(template for template in templates if template.slug == SLUG)
    scored = (await api.client.post(f"{PATH}/score", json={"rows": source.stream[:60]})).json()
    waiting = next(d for d in scored["decisions"] if d["execution_status"] == "awaiting_approval")
    await api.client.post(f"{V1}/decisions/{waiting['id']}/approve", json={})
    [totals] = await rows(api, "totals")

    kpis = (await api.client.get(PATH)).json()["kpis"]
    assert totals["worth_usd"] == pytest.approx(kpis["net_value_saved_usd"]) != 0
    newest = [order["created_at"] for order in await rows(api, "orders", limit=50)]
    assert newest == sorted(newest, reverse=True)
    problem = next(g["group"] for g in await rows(api, "breakdown") if g["group"] != "fine")
    only = await rows(api, "orders", problem=problem, limit=50)
    assert only and {order["problem"] for order in only} == {problem}
    dear = await rows(api, "orders", min_at_stake_usd=200, limit=50)
    assert all(order["at_stake_usd"] >= 200 for order in dear)
    [counted] = await rows(api, "totals", min_at_stake_usd=200)
    assert 0 < counted["orders"] < 60
    money = await rows(api, "trend", measure="at_stake_usd", points=4)
    assert sum(run["value"] for run in money) == pytest.approx(totals["at_stake_usd"])

    many = await rows(api, "breakdown", group_by="column", column="cart_total_usd", measure="at_stake_usd")
    assert len(many) == 50 and many[-1]["group"] == "everything else"
    assert sum(group["orders"] for group in many) == 60
    assert sum(group["value"] for group in many) == pytest.approx(totals["at_stake_usd"])


async def test_many_step_calls_at_once_do_not_run_out_of_connections(api: Api) -> None:
    await api.client.get(f"{PATH}/query/totals")
    replies = await asyncio.gather(*(api.client.get(f"{PATH}/query/steps?hours=1") for _ in range(20)))
    assert [reply.status_code for reply in replies] == [200] * 20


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
        "breakdown?column=account_tier": "column",
    }
    for call, field in wrong.items():
        reply = await api.client.get(f"{PATH}/query/{call}")
        assert reply.status_code == 422, f"{call}: {reply.text}"
        detail = reply.json()["detail"]
        named = detail.split(":")[0] if isinstance(detail, str) else detail[0]["loc"][0]
        assert named == field, call
