from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models.entities import ArenaRun, Workspace
from tests.conftest import Api
from tests.test_api_endpoints import sse_events

V1 = "/api/v1"
FINTECH = "fintech_checkout"
TARIFF = "supply_chain_tariff"
LANES = ["cold_start_xgboost", "csv_prompt_llm", "rowzero_gpu"]


def metrics(lane: str) -> dict:
    return {"lane": lane, "status": "completed", "detail": "", "rows": 20, "macro_f1": 0.5}


async def store(api: Api, slug: str, anchor_count: int, age_minutes: int) -> None:
    async with api.app.state.sessions() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
        session.add(
            ArenaRun(
                workspace_id=workspace.id,
                anchor_count=anchor_count,
                test_row_count=20,
                created_at=datetime.now(UTC) - timedelta(minutes=age_minutes),
                xgboost_metrics=metrics(LANES[0]),
                csv_llm_metrics=metrics(LANES[1]),
                rowzero_metrics=metrics(LANES[2]),
            )
        )
        await session.commit()


async def runs(api: Api, slug: str = FINTECH) -> list[dict]:
    response = await api.client.get(f"{V1}/workspaces/{slug}/arena/runs")
    assert response.status_code == 200
    return response.json()


async def test_no_runs_before_the_first_one(api: Api) -> None:
    assert await runs(api) == []


async def test_a_finished_run_is_listed_with_the_numbers_it_streamed(api: Api) -> None:
    body = {"anchor_count": 8, "test_rows": 20}
    events = sse_events((await api.client.post(f"{V1}/workspaces/{FINTECH}/arena/run", json=body)).text)
    summary = events[-1][1]
    [stored] = await runs(api)
    assert stored["run_id"] == summary["run_id"]
    assert (stored["anchor_count"], stored["test_row_count"]) == (8, 20)
    assert stored["lanes"] == summary["lanes"]


async def test_runs_come_newest_first_and_only_from_their_workspace(api: Api) -> None:
    for anchors, age in ((4, 30), (16, 10), (8, 20)):
        await store(api, FINTECH, anchors, age)
    await store(api, TARIFF, 32, 1)
    assert [run["anchor_count"] for run in await runs(api)] == [16, 8, 4]
    assert [run["anchor_count"] for run in await runs(api, TARIFF)] == [32]


async def test_the_lanes_keep_a_fixed_order(api: Api) -> None:
    await store(api, FINTECH, 4, 1)
    [run] = await runs(api)
    assert [lane["lane"] for lane in run["lanes"]] == LANES


async def test_an_unknown_workspace_is_a_404(api: Api) -> None:
    response = await api.client.get(f"{V1}/workspaces/nope_nothing/arena/runs")
    assert response.status_code == 404


async def test_no_point_of_the_curve_by_examples_disappears(api: Api) -> None:
    await store(api, FINTECH, 4, 100)
    for age in range(7):
        await store(api, FINTECH, 8, age)
    assert [run["anchor_count"] for run in await runs(api)] == [8, 8, 8, 8, 8, 4]
