"""The seed script against the running app, then what a public demo does to it afterwards."""

import asyncio
import importlib.util
import sys
from datetime import UTC, datetime, timedelta
from types import ModuleType

from sqlalchemy import select

from app.config import REPO_ROOT
from app.models.entities import AnchorRow, AutomationRule, Policy, TrainedModel, Workspace
from conftest import Api

V1 = "/api/v1"
SHOP, SLUG = "supply_chain_tariff", f"{V1}/workspaces/supply_chain_tariff"


def script(api: Api) -> ModuleType:
    """scripts/seed_demo.py, its HTTP calls answered by this app."""
    spec = importlib.util.spec_from_file_location("seed_demo", REPO_ROOT / "scripts" / "seed_demo.py")
    seed = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(seed)
    loop = asyncio.get_running_loop()

    def call(base: str, method: str, path: str, body: dict | None = None, timeout: float = 60):
        request = api.client.request(method, V1 + path, json=body, timeout=timeout)
        reply = asyncio.run_coroutine_threadsafe(request, loop).result()
        if reply.status_code >= 400:
            raise seed.ApiError(reply.status_code, reply.text)
        return reply.json()

    seed.call = call
    return seed


async def run_spread(seed: ModuleType, api: Api, monkeypatch) -> None:
    """scripts/spread_week.py on the app's database, the second half of `make demo-seed`."""
    monkeypatch.setitem(sys.modules, "seed_demo", seed)
    spec = importlib.util.spec_from_file_location("spread_week", REPO_ROOT / "scripts" / "spread_week.py")
    week = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(week)
    monkeypatch.setattr(week, "get_settings", lambda: api.app.state.settings)
    await week.lay_week(await asyncio.to_thread(week.newest_orders, V1))


async def run_seed(seed: ModuleType, monkeypatch) -> None:
    monkeypatch.setattr(sys, "argv", ["seed_demo", "--workspaces", SHOP, "--skip-arena"])
    await asyncio.to_thread(seed.main)


async def held(api: Api) -> dict:
    """What a restore may change, as stored."""
    async with api.app.state.sessions() as session:
        mine = await session.scalar(select(Workspace.id).where(Workspace.slug == SHOP))

        async def rows(table: type, *columns: str) -> list[tuple]:
            found = await session.scalars(select(table).where(table.workspace_id == mine))
            return sorted(tuple(str(getattr(row, name)) for name in columns) for row in found)

        policies = await session.scalars(select(Policy).where(Policy.workspace_id == mine, Policy.is_active))
        return {
            "policy": [(p.execution_mode, float(p.auto_approve_max_cost_usd)) for p in policies],
            "rules": await rows(AutomationRule, "id", "outcome", "is_enabled", "conditions"),
            "anchors": await rows(AnchorRow, "id", "source", "is_enabled"),
            "live": [m for m in await rows(TrainedModel, "id", "status") if m[1] == "live"],
        }


async def test_a_seeded_demo_is_put_back_as_seeded_and_can_be_seeded_again(api: Api, monkeypatch) -> None:
    seed = script(api)
    await run_seed(seed, monkeypatch)
    await run_spread(seed, api, monkeypatch)
    seeded = await held(api)
    assert seeded["policy"] == [("autonomous", 200.0)] and seeded["rules"] and seeded["live"]
    assert any(source in ("confirm", "override") for _, source, _ in seeded["anchors"])

    # An hour after the seed nobody has done anything more.
    await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(minutes=61))
    assert await held(api) == seeded

    # A visitor undoes it, leaves a run waiting for a yes and presses Stop.
    rule = (await api.client.get(f"{SLUG}/automations")).json()[0]["id"]
    anchor = (await api.client.get(SLUG)).json()["anchors"][0]["id"]
    for method, url, body in (
        ("DELETE", f"{V1}/automations/{rule}", None),
        ("PATCH", f"{SLUG}/anchors/{anchor}", {"is_enabled": False}),
        ("PUT", f"{SLUG}/policy", {"execution_mode": "shadow"}),
        ("POST", f"{SLUG}/workflows/clear_queue/run", {}),
        ("PUT", f"{SLUG}/stop", {"is_stopped": True}),
    ):
        reply = await api.client.request(method, url, json=body)
        assert reply.status_code < 300, reply.text
    assert await held(api) != seeded
    assert (await api.client.post(f"{SLUG}/restore")).status_code == 200
    assert await held(api) == seeded

    # And the seed itself gets past Stop and an open run.
    for method, url, body in (
        ("POST", f"{SLUG}/workflows/clear_queue/run", {}),
        ("PUT", f"{SLUG}/stop", {"is_stopped": True}),
    ):
        assert (await api.client.request(method, url, json=body)).status_code < 300
    runs = (await api.client.get(f"{SLUG}/workflow-runs")).json()
    assert [run["status"] for run in runs if run["kind"] == "clear_queue"][0] in ("running", "needs_you")
    await run_seed(seed, monkeypatch)
    listed = (await api.client.get(f"{V1}/workspaces")).json()
    assert not next(w for w in listed if w["slug"] == SHOP)["is_stopped"]
    runs = (await api.client.get(f"{SLUG}/workflow-runs")).json()
    assert not [run for run in runs if run["status"] in ("running", "needs_you")]
