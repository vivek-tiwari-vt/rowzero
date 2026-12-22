"""A removed business: the model worker forgets its examples, and work that meets the removal ends well."""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fakes import HELD_WHILE_WAITING
from sqlalchemy import func, select
from test_access import PASSWORD, add_business, browser, business, fintech, sign_up

from app.models.entities import WorkflowRun
from app.schemas.seed import SeedTemplate
from app.services import automations
from app.services.workflows import REGISTRY
from conftest import Api
from worker import Worker

V1 = "/api/v1"
SHOP = "corner_shop"


def stored(worker: Worker) -> list[str]:
    return [bundle.workspace_id for bundle in worker.store.load_all()]


async def shop(api: Api, templates: list[SeedTemplate]) -> httpx.AsyncClient:
    owner = browser(api)
    await add_business(owner, templates, SHOP)
    row = fintech(templates).stream[0]
    assert (await owner.post(f"{V1}/workspaces/{SHOP}/score", json={"rows": [row]})).status_code == 200
    return owner


async def test_removing_a_business_drops_it_from_the_worker(
    api: Api, templates: list[SeedTemplate], worker: Worker
) -> None:
    owner = await shop(api, templates)
    assert SHOP in worker.contexts and SHOP in stored(worker)
    assert (await owner.delete(f"{V1}/workspaces/{SHOP}")).status_code == 204
    assert SHOP not in worker.contexts and SHOP not in stored(worker)
    assert not vars(worker.engine), "the engine still holds the rows it was fitted on"
    assert (await api.app.state.gpu.tiers[0].http.delete(f"/context/{SHOP}")).status_code == 204


async def test_a_worker_that_was_away_forgets_on_a_later_beat(
    api: Api, templates: list[SeedTemplate], worker: Worker
) -> None:
    owner = await shop(api, templates)
    tier = api.app.state.gpu.tiers[0]
    away = True

    async def cut(request: httpx.Request) -> None:
        if away:
            raise httpx.ConnectError("away", request=request)

    tier.http.event_hooks["request"].append(cut)
    assert (await owner.delete(f"{V1}/workspaces/{SHOP}")).status_code == 204
    assert SHOP in stored(worker)
    away = False
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    assert SHOP not in worker.contexts and SHOP not in stored(worker)


async def test_a_worker_that_could_not_let_go_is_asked_again(
    api: Api, templates: list[SeedTemplate], worker: Worker
) -> None:
    owner = await shop(api, templates)
    forget = worker.engine.forget
    failures = [RuntimeError("out of memory")]

    def fail_once() -> None:
        if failures:
            raise failures.pop()
        forget()

    worker.engine.forget = fail_once  # the next real forget clears it from the engine again
    with pytest.raises(RuntimeError):  # the test client passes the worker's error on, where HTTP says 500
        worker.drop(SHOP)
    assert SHOP in worker.held() and vars(worker.engine)
    assert (await owner.delete(f"{V1}/workspaces/{SHOP}")).status_code == 204
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    assert SHOP not in worker.held() and not vars(worker.engine)


async def test_an_expired_demo_team_leaves_nothing_at_the_worker(
    api: Api, templates: list[SeedTemplate], worker: Worker
) -> None:
    visitor = browser(api)
    assert (await visitor.post(f"{V1}/auth/try-team")).status_code == 200
    mine = next(w for w in (await visitor.get(f"{V1}/workspaces")).json() if w["is_yours"])["slug"]
    row = fintech(templates).stream[0]
    assert (await visitor.post(f"{V1}/workspaces/{mine}/score", json={"rows": [row]})).status_code == 200
    assert mine in stored(worker)
    await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(hours=25))
    assert mine not in stored(worker)


async def test_a_score_or_replay_that_meets_a_removal_is_not_found(
    api: Api, templates: list[SeedTemplate]
) -> None:
    source = fintech(templates)
    owner = browser(api)
    tier = api.app.state.gpu.tiers[0]
    remove_now = False

    async def remove_during_scoring(request: httpx.Request) -> None:
        nonlocal remove_now
        if remove_now and request.url.path == "/score":
            remove_now = False
            assert (await owner.delete(f"{V1}/workspaces/{SHOP}")).status_code == 204

    tier.http.event_hooks["request"].append(remove_during_scoring)
    config = business(templates, SHOP) | {"rows": source.anchors + source.stream[:100]}
    for path, body in (
        ("score", {"rows": source.stream[:1]}),
        ("stream/control", {"action": "inject_anomaly_burst"}),
    ):
        assert (await owner.post(f"{V1}/workspaces", json=config)).status_code == 201
        remove_now = True
        reply = await owner.post(f"{V1}/workspaces/{SHOP}/{path}", json=body)
        assert reply.status_code == 404, f"{path}: {reply.status_code} {reply.text}"


@pytest.mark.parametrize(
    ("path", "body"),
    [("score", None), ("stream/control", {"action": "inject_anomaly_burst"})],
)
async def test_a_removal_just_before_the_save_is_not_found(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch, path: str, body: dict | None
) -> None:
    """After the last read before the save, so only the foreign key can notice."""
    source = fintech(templates)
    owner = browser(api)
    config = business(templates, SHOP) | {"rows": source.anchors + source.stream[:100]}
    assert (await owner.post(f"{V1}/workspaces", json=config)).status_code == 201
    active_policy = automations.active_policy

    async def then_removed(*args):
        policy = await active_policy(*args)
        assert (await owner.delete(f"{V1}/workspaces/{SHOP}")).status_code == 204
        # The save that is waiting for this runs in the same task, so its connection is not the removal's.
        HELD_WHILE_WAITING.clear()
        return policy

    monkeypatch.setattr(automations, "active_policy", then_removed)
    reply = await owner.post(f"{V1}/workspaces/{SHOP}/{path}", json=body or {"rows": source.stream[:1]})
    assert reply.status_code == 404, reply.text


async def test_the_last_member_leaving_takes_the_rows_from_the_worker(
    api: Api, templates: list[SeedTemplate], worker: Worker
) -> None:
    owner = browser(api)
    await sign_up(owner, "owner@shop.test")
    await add_business(owner, templates, SHOP)
    row = fintech(templates).stream[0]
    assert (await owner.post(f"{V1}/workspaces/{SHOP}/score", json={"rows": [row]})).status_code == 200
    left = await owner.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
    assert left.status_code == 200, left.text
    assert SHOP not in worker.contexts and SHOP not in stored(worker)


@pytest.mark.parametrize("by", ["its owner", "the account", "the heartbeat"])
async def test_a_removal_first_ends_the_run_at_work(
    api: Api, templates: list[SeedTemplate], monkeypatch: pytest.MonkeyPatch, by: str
) -> None:
    """A run saves its row and then needs its business's, which a removal locks the other way round."""
    owner = browser(api)
    if by == "its owner":
        await add_business(owner, templates, SHOP)
    elif by == "the account":
        await sign_up(owner, "ada@shop.test")
        await add_business(owner, templates, SHOP)
    else:
        await owner.post(f"{V1}/auth/try-team")
    mine = next(w for w in (await owner.get(f"{V1}/workspaces")).json() if w["is_yours"])["slug"]
    at_work = asyncio.Event()

    async def never_ends(_) -> dict:
        at_work.set()
        await asyncio.Event().wait()

    steps = REGISTRY["health_round"].steps
    monkeypatch.setitem(steps, next(iter(steps)), never_ends)
    assert (
        await owner.post(f"{V1}/workspaces/{mine}/workflows/health_round/run", json={})
    ).status_code == 202
    await at_work.wait()
    if by == "its owner":
        assert (await owner.delete(f"{V1}/workspaces/{mine}")).status_code == 204
    elif by == "the account":
        gone = await owner.request("DELETE", f"{V1}/me", json={"password": PASSWORD})
        assert gone.status_code == 200, gone.text
    else:
        await api.app.state.heartbeat.beat(datetime.now(UTC) + timedelta(hours=25))
    assert not api.app.state.workflows.tasks, "work goes on for a business that is gone"
    async with api.app.state.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(WorkflowRun)) == 0
