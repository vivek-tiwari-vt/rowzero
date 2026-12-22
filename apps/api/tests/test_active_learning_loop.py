import pytest
from sqlalchemy import func, select

from app.models.entities import AnchorRow
from app.schemas.seed import SeedTemplate
from tests.conftest import Api
from worker import Worker

V1 = "/api/v1"
SLUGS = [
    "fintech_checkout",
    "supply_chain_tariff",
    "clinical_readmission",
    "saas_churn_guard",
    "nebius_gpu_finops",
    "cnc_yield_guard",
]


async def zero_day_decisions(api: Api, slug: str, bursts: int = 4) -> list[dict]:
    queue = api.app.state.streams.subscribe(slug)
    for _ in range(bursts):
        await api.client.post(
            f"{V1}/workspaces/{slug}/stream/control", json={"action": "inject_anomaly_burst"}
        )
    events = [queue.get_nowait() for _ in range(queue.qsize())]
    return [data for event, data in events if event == "decision_created"]


@pytest.mark.parametrize("slug", SLUGS)
async def test_an_override_on_a_zero_day_row_becomes_an_anchor_without_hurting_validation(
    api: Api, worker: Worker, templates: list[SeedTemplate], slug: str
) -> None:
    template = next(item for item in templates if item.slug == slug)
    truth = {row[template.id_column]: row[template.target_column] for row in template.stream}
    decisions = await zero_day_decisions(api, slug)
    wrong = next(item for item in decisions if item["predicted_class"] != truth[item["external_row_id"]])
    label = truth[wrong["external_row_id"]]

    response = await api.client.post(
        f"{V1}/decisions/{wrong['id']}/feedback",
        json={"corrected_label": label, "rationale": "Zero-day pattern"},
    )
    assert response.status_code == 200, response.text
    lift = response.json()
    assert (lift["anchor_count"], lift["anchor_source"], lift["validation_rows"]) == (33, "override", 40)
    assert lift["engine_used"] == "cpu-dev-fallback"
    assert 0 <= lift["f1_before"] <= 1
    assert lift["f1_after"] >= lift["f1_before"], lift

    async with api.app.state.sessions() as session:
        added = await session.scalar(select(AnchorRow).where(AnchorRow.source == "override"))
        assert await session.scalar(select(func.count()).select_from(AnchorRow)) == 6 * 32 + 1
    assert (added.assigned_label, added.operator_rationale) == (label, "Zero-day pattern")
    assert added.row_payload == wrong["masked_payload"]
    context = worker.contexts[slug]
    taught = [anchor for anchor in context.bundle.anchors if anchor.rationale == "Zero-day pattern"]
    assert len(context.bundle.anchors) == 33 and [anchor.label for anchor in taught] == [label]
    assert slug not in worker.unpersisted

    rescored = (
        await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": [wrong["masked_payload"]]})
    ).json()["decisions"][0]
    assert rescored["class_probabilities"][label] > wrong["class_probabilities"].get(label, 0.0)


async def test_confirming_a_prediction_and_bad_feedback(api: Api, templates: list[SeedTemplate]) -> None:
    slug = "fintech_checkout"
    queue = api.app.state.streams.subscribe(slug)
    [decision] = (
        await api.client.post(f"{V1}/workspaces/{slug}/score", json={"rows": templates[0].stream[:1]})
    ).json()["decisions"]
    path = f"{V1}/decisions/{decision['id']}/feedback"
    unknown = await api.client.post(path, json={"corrected_label": "not_a_class"})
    assert unknown.status_code == 422 and "not one of this business" in unknown.json()["detail"]

    confirmed = (await api.client.post(path, json={"corrected_label": decision["predicted_class"]})).json()
    assert (confirmed["anchor_source"], confirmed["anchor_count"]) == ("confirm", 33)
    events = [queue.get_nowait() for _ in range(queue.qsize())]
    assert events[-1] == ("active_learning_lift", confirmed | {"decision_id": decision["id"]})

    twice = await api.client.post(path, json={"corrected_label": decision["predicted_class"]})
    assert twice.status_code == 409 and twice.json()["detail"] == "Someone already said what this order was."
    detail = (await api.client.get(f"{V1}/workspaces/{slug}")).json()
    assert detail["recent_decisions"][0]["ground_truth_label"] == decision["predicted_class"]
    assert len(detail["anchors"]) == 33
