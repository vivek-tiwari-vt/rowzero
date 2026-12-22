import asyncio
from collections import defaultdict
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import delete, select, update

from app.models.entities import AnchorRow, WorkspaceRow
from app.schemas.api import ARENA_EVENTS, STREAM_EVENTS
from app.schemas.seed import SeedTemplate
from app.services.stream_manager import StreamManager
from tests.conftest import Api
from tests.test_api_endpoints import sse_events, template
from worker import Worker

V1 = "/api/v1"
FINTECH = "fintech_checkout"
TARIFF = "supply_chain_tariff"


async def detail(api: Api, slug: str = FINTECH) -> dict:
    return (await api.client.get(f"{V1}/workspaces/{slug}")).json()


async def toggle(api: Api, anchor_id: str, enabled: bool, slug: str = FINTECH):
    return await api.client.patch(f"{V1}/workspaces/{slug}/anchors/{anchor_id}", json={"is_enabled": enabled})


def drained(queue: asyncio.Queue) -> list[tuple[str, dict]]:
    """Without the record lines, which every change also publishes."""
    events = [queue.get_nowait() for _ in range(queue.qsize())]
    return [(event, data) for event, data in events if event != "activity_added"]


async def unobserve_a_class(api: Api) -> str:
    """Disables every anchor of the class with the fewest anchors and returns that class."""
    by_class = defaultdict(list)
    for anchor in (await detail(api))["anchors"]:
        by_class[anchor["assigned_label"]].append(anchor["id"])
    name = min(by_class, key=lambda label: len(by_class[label]))
    for anchor_id in by_class[name]:
        response = await toggle(api, anchor_id, False)
        assert response.status_code == 200, response.text
    assert response.json()["unobserved_classes"] == [name]
    return name


async def test_a_class_without_anchors_is_reported_in_score_what_if_and_the_telemetry_event(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    scored = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[:2]})
    ).json()
    assert scored["telemetry"]["unobserved_classes"] == []

    missing = await unobserve_a_class(api)
    scored = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[:2]})
    ).json()
    assert scored["telemetry"]["unobserved_classes"] == [missing]
    what_if = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/what-if", json={"row": fintech.stream[0]})
    ).json()
    assert what_if["telemetry"]["unobserved_classes"] == [missing]

    queue = api.app.state.streams.subscribe(FINTECH)
    await api.client.post(
        f"{V1}/workspaces/{FINTECH}/stream/control", json={"action": "inject_anomaly_burst"}
    )
    telemetry = [data for event, data in drained(queue) if event == "finops_telemetry"]
    assert len(telemetry) == 5 and all(item["unobserved_classes"] == [missing] for item in telemetry)


async def test_an_anchor_can_be_switched_off_and_on_again(
    api: Api, worker: Worker, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    rows = fintech.stream[:20]
    anchors = (await detail(api))["anchors"]
    target = anchors[0]
    scores_before = (await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": rows})).json()
    key_before = worker.contexts[FINTECH].key
    limiter = api.app.state.score_limiter
    spent = sum(len(hits) for hits in limiter.hits.values())

    off = await toggle(api, target["id"], False)
    assert off.status_code == 200, off.text
    body = off.json()
    assert body["anchor"] == target | {"is_enabled": False}
    assert (body["anchor_count"], body["tier"], body["persisted"]) == (31, "primary", True)
    assert body["engine_used"] == "cpu-dev-fallback" and body["unobserved_classes"] == []
    assert sum(len(hits) for hits in limiter.hits.values()) == spent + 1, "one unit of the scores limit"
    assert len(worker.contexts[FINTECH].bundle.anchors) == 31
    assert worker.contexts[FINTECH].key != key_before

    after_off = await detail(api)
    assert len(after_off["anchors"]) == 32, "a disabled anchor stays listed so it can be switched back on"
    assert [(item["id"], item["is_enabled"]) for item in after_off["anchors"] if not item["is_enabled"]] == [
        (target["id"], False)
    ]
    summaries = (await api.client.get(f"{V1}/workspaces")).json()
    assert next(item for item in summaries if item["slug"] == FINTECH)["anchor_count"] == 31
    scores_off = (await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": rows})).json()
    assert scores_off["telemetry"]["unobserved_classes"] == []

    on = await toggle(api, target["id"], True)
    assert on.status_code == 200 and on.json()["anchor_count"] == 32
    assert len(worker.contexts[FINTECH].bundle.anchors) == 32 and worker.contexts[FINTECH].key == key_before
    assert [item["is_enabled"] for item in (await detail(api))["anchors"]] == [True] * 32
    scores_after = (await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": rows})).json()
    assert [item["class_probabilities"] for item in scores_after["decisions"]] == [
        item["class_probabilities"] for item in scores_before["decisions"]
    ]


async def test_an_anchor_that_would_leave_too_few_is_refused_and_nothing_changes(
    api: Api, worker: Worker
) -> None:
    anchors = (await detail(api))["anchors"]
    async with api.app.state.sessions() as session:
        await session.execute(
            update(AnchorRow)
            .where(AnchorRow.id.in_([UUID(item["id"]) for item in anchors[2:]]))
            .values(is_enabled=False)
        )
        await session.commit()
    kept = [UUID(item["id"]) for item in anchors[:2]]
    assert (await toggle(api, str(kept[0]), True)).status_code == 200
    key_before = worker.contexts[FINTECH].key
    refused = await toggle(api, str(kept[0]), False)
    assert refused.status_code == 409, refused.text
    assert "at least 2" in refused.json()["detail"]
    async with api.app.state.sessions() as session:
        still = [
            row.id
            for row in await session.scalars(
                select(AnchorRow).where(AnchorRow.id.in_(kept), AnchorRow.is_enabled)
            )
        ]
    assert sorted(still) == sorted(kept)
    assert worker.contexts[FINTECH].key == key_before


async def test_the_last_example_with_an_amount_stays_on(api: Api) -> None:
    anchors = (await detail(api, TARIFF))["anchors"]
    valued = [UUID(item["id"]) for item in anchors]
    async with api.app.state.sessions() as session:
        rows = list(await session.scalars(select(AnchorRow).where(AnchorRow.id.in_(valued))))
        column = (await detail(api, TARIFF))["policy"]["regression_column"]
        # Only the first two examples keep their amount.
        for row in rows:
            if row.id not in valued[:2]:
                row.row_payload = {name: value for name, value in row.row_payload.items() if name != column}
        await session.commit()
    refused = await toggle(api, str(valued[0]), False, slug=TARIFF)
    assert refused.status_code == 409 and "with an amount" in refused.json()["detail"], refused.text


async def test_a_worker_that_refuses_the_bundle_leaves_the_anchor_as_it_was(api: Api) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"detail": "too few regression values"})

    anchor = (await detail(api))["anchors"][0]
    api.app.state.gpu.tiers[0].http = httpx.AsyncClient(
        transport=httpx.MockTransport(refuse), base_url="http://primary"
    )
    refused = await toggle(api, anchor["id"], False)
    assert (
        refused.status_code == 409
        and refused.json()["detail"] == "The scoring engine could not use this request."
    )
    assert next(item for item in (await detail(api))["anchors"] if item["id"] == anchor["id"])["is_enabled"]


async def test_anchor_toggles_check_the_workspace_and_the_body(api: Api) -> None:
    mine = (await detail(api))["anchors"][0]["id"]
    theirs = (await detail(api, TARIFF))["anchors"][0]["id"]
    assert (await toggle(api, theirs, False)).status_code == 404
    assert (await toggle(api, str(uuid4()), False)).status_code == 404
    assert (await toggle(api, mine, False, slug="nope")).status_code == 404
    assert (await detail(api, TARIFF))["anchors"][0]["is_enabled"] is True
    path = f"{V1}/workspaces/{FINTECH}/anchors/{mine}"
    for body in ({"is_enabled": False, "extra": 1}, {}, {"is_enabled": "maybe"}):
        assert (await api.client.patch(path, json=body)).status_code == 422, body
    assert (
        await api.client.patch(f"{V1}/workspaces/{FINTECH}/anchors/not-a-uuid", json={"is_enabled": True})
    ).status_code == 422


async def test_the_browser_may_send_patch_from_the_configured_origin(api: Api) -> None:
    path = f"{V1}/workspaces/{FINTECH}/anchors/{uuid4()}"
    headers = {"origin": "http://localhost:3000", "access-control-request-method": "PATCH"}
    allowed = await api.client.options(path, headers=headers)
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "PATCH" in allowed.headers["access-control-allow-methods"]
    other = await api.client.options(path, headers=headers | {"origin": "http://evil.example"})
    assert other.status_code == 400


async def test_the_arena_streams_running_numbers_and_can_leave_out_the_zero_day_rows(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    path = f"{V1}/workspaces/{FINTECH}/arena/run"
    events = sse_events((await api.client.post(path, json={"anchor_count": 8, "test_rows": 60})).text)
    summary = events[-1][1]
    zero_day = 150 - fintech.zero_day.holdout_start
    assert (summary["zero_day_rows"], summary["zero_day_start"]) == (zero_day, 60 - zero_day)
    lanes = {lane["lane"]: lane for lane in summary["lanes"]}
    for name in ("cold_start_xgboost", "rowzero_gpu"):
        progress = [data for event, data in events if event == "arena_progress" and data["lane"] == name]
        assert [item["done"] for item in progress] == [25, 50, 60]
        assert all(set(item) == {"lane", "done", "total", "macro_f1", "net_saved_usd"} for item in progress)
        assert (progress[-1]["macro_f1"], progress[-1]["net_saved_usd"]) == (
            lanes[name]["macro_f1"],
            lanes[name]["net_saved_usd"],
        )

    events = sse_events(
        (
            await api.client.post(path, json={"anchor_count": 8, "test_rows": 60, "include_zero_day": False})
        ).text
    )
    summary = events[-1][1]
    assert (summary["test_row_count"], summary["zero_day_rows"], summary["zero_day_start"]) == (60, 0, None)


async def test_the_arena_reports_an_error_as_a_contract(api: Api) -> None:
    async with api.app.state.sessions() as session:
        await session.execute(delete(WorkspaceRow).where(WorkspaceRow.split == "holdout"))
        await session.commit()
    events = sse_events((await api.client.post(f"{V1}/workspaces/{FINTECH}/arena/run", json={})).text)
    assert [event for event, _ in events] == ["arena_error"]
    assert "no held-out labelled rows" in events[0][1]["message"] and set(events[0][1]) == {"message"}


def totals(decisions: list[dict]) -> dict:
    executed = [
        item["executed_action"]
        for item in decisions
        if item["execution_status"] in ("auto_executed", "approved")
    ]
    return {
        "rows_scored": len(decisions),
        "risky_rows": sum(item["execution_status"] != "no_action" for item in decisions),
        "actions_executed": len(executed),
        "net_value_saved_usd": pytest.approx(sum(action["delta_ev_usd"] for action in executed)),
    }


async def test_kpis_follow_scoring_approval_autonomous_mode_and_reset(
    api: Api, templates: list[SeedTemplate]
) -> None:
    fintech = template(templates, FINTECH)
    streams = api.app.state.streams
    queue = streams.subscribe(FINTECH)
    empty = {"rows_scored": 0, "risky_rows": 0, "actions_executed": 0, "net_value_saved_usd": 0}
    assert (await detail(api))["kpis"] == empty

    decisions = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[:40]})
    ).json()["decisions"]
    kpis = (await detail(api))["kpis"]
    assert kpis == totals(decisions) and kpis["risky_rows"] > 0 and kpis["actions_executed"] == 0
    assert drained(queue)[-1] == ("workspace_kpis", kpis), "published after the decisions were stored"

    pending = next(item for item in decisions if item["execution_status"] == "awaiting_approval")
    approved = (await api.client.post(f"{V1}/decisions/{pending['id']}/approve", json={})).json()
    after = (await detail(api))["kpis"]
    assert after["actions_executed"] == 1
    assert after["net_value_saved_usd"] == pytest.approx(pending["recommended_action"]["delta_ev_usd"])
    assert approved["executed_action"] == pending["recommended_action"]
    assert after["rows_scored"] == 40 and after["risky_rows"] == kpis["risky_rows"]
    assert drained(queue) == [("decision_updated", approved), ("workspace_kpis", after)]

    await api.client.put(
        f"{V1}/workspaces/{FINTECH}/policy",
        json={"execution_mode": "autonomous", "auto_approve_max_cost_usd": 3.0},
    )
    drained(queue)
    auto = (
        await api.client.post(f"{V1}/workspaces/{FINTECH}/score", json={"rows": fintech.stream[40:80]})
    ).json()["decisions"]
    assert any(item["execution_status"] == "auto_executed" for item in auto)
    kpis = (await detail(api))["kpis"]
    assert kpis["actions_executed"] == 1 + sum(item["execution_status"] == "auto_executed" for item in auto)
    assert kpis["net_value_saved_usd"] == pytest.approx(
        after["net_value_saved_usd"] + totals(auto)["net_value_saved_usd"].expected
    )
    assert drained(queue)[-1] == ("workspace_kpis", kpis)

    streams.stream(FINTECH).position = 100
    await api.client.post(
        f"{V1}/workspaces/{FINTECH}/stream/control", json={"action": "inject_anomaly_burst"}
    )
    burst = (await detail(api))["kpis"]
    assert burst["rows_scored"] == 85
    published = [data for event, data in drained(queue) if event == "workspace_kpis"]
    assert len(published) == 5 and published[-1] == burst

    await api.client.post(f"{V1}/workspaces/{FINTECH}/stream/control", json={"action": "reset"})
    assert (await detail(api))["kpis"] == empty
    assert ("workspace_kpis", empty) in drained(queue)


def test_every_stream_and_arena_event_has_a_contract() -> None:
    assert set(STREAM_EVENTS) >= {"stream_error", "active_learning_lift", "workspace_kpis"}
    assert set(ARENA_EVENTS) == {"arena_progress", "arena_summary", "arena_error"}


def restarted(api: Api) -> StreamManager:
    """What an API restart leaves: a new manager over the same database."""
    state = api.app.state
    return StreamManager(state.sessions, state.gpu, state.sender, state.settings.auto_start_ceiling_usd)


async def stored_ids(api: Api) -> list[str]:
    return [item["external_row_id"] for item in (await detail(api))["recent_decisions"]]


async def test_a_restarted_stream_goes_on_after_the_last_row_it_scored(api: Api) -> None:
    before = api.app.state.streams
    for _ in range(3):
        await before.step(FINTECH)
    fresh = restarted(api)
    assert (await fresh.state(FINTECH)).position == 3
    next_row = await fresh.step(FINTECH)
    assert next_row.external_row_id not in (await stored_ids(api))[1:], "a row is never scored twice"
    assert (await fresh.state(FINTECH)).position == 4


async def test_a_restarted_stream_remembers_where_a_drift_burst_moved_it(api: Api) -> None:
    before = api.app.state.streams
    await before.step(FINTECH)
    await before.control(FINTECH, "inject_anomaly_burst", 900)
    moved = (await before.state(FINTECH)).position
    assert moved > 5
    fresh = restarted(api)
    assert (await fresh.state(FINTECH)).position == moved
    assert (await fresh.step(FINTECH)) is not None
    assert (await fresh.state(FINTECH)).position == moved + 1


async def test_the_first_step_after_a_restart_restores_before_it_scores(api: Api) -> None:
    for _ in range(2):
        await api.app.state.streams.step(FINTECH)
    fresh = restarted(api)
    await fresh.step(FINTECH)
    assert (await fresh.state(FINTECH)).position == 3
    ids = await stored_ids(api)
    assert len(ids) == len(set(ids)) == 3


async def test_a_reset_after_a_restart_ends_at_zero_with_no_decisions(api: Api) -> None:
    await api.app.state.streams.step(FINTECH)
    fresh = restarted(api)
    assert (await fresh.control(FINTECH, "reset", 900)).position == 0
    assert (await detail(api))["kpis"]["rows_scored"] == 0
    assert (await fresh.state(FINTECH)).position == 0
