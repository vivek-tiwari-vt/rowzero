"""A removed business: the model worker forgets its examples, and work that meets the removal ends well."""

from datetime import UTC, datetime, timedelta

import httpx
from test_access import PASSWORD, add_business, browser, business, fintech, sign_up

from app.schemas.seed import SeedTemplate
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
