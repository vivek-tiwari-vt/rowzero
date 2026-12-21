import pytest
from fastapi.testclient import TestClient

from conftest import bundle_payload, rows_of
from server import create_app
from test_tabular_adapter_contracts import synthetic_payload

SLUG = "fintech_checkout"


@pytest.fixture
def client(worker):
    with TestClient(create_app(worker)) as running:
        yield running


def test_health_names_the_engine_that_answers(client, worker):
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["engine_used"] == worker.engine.label
    assert body["reads_policy_text"] == worker.engine.reads_policy_text
    assert body["workspaces"] == 0
    assert body["checkpoint_store"] == "memory (not durable)"
    assert body["last_checkpoint_at"] is None


def test_sync_then_score(client, worker):
    synced = client.post("/context/sync", json=bundle_payload(SLUG))
    assert synced.status_code == 200
    assert synced.json()["anchor_count"] == 32
    assert synced.json()["engine_used"] == worker.engine.label
    assert synced.json()["policy_predicates"]

    rows = rows_of(SLUG, "validation")[:5]
    scored = client.post("/score", json={"workspace_id": SLUG, "rows": rows})
    assert scored.status_code == 200
    body = scored.json()
    assert len(body["scores"]) == 5
    assert body["engine_used"] == worker.engine.label
    assert body["gpu_inference_ms"] > 0
    assert set(body["scores"][0]) == {
        "predicted_class",
        "class_probabilities",
        "p_safe",
        "quantiles",
        "ood_score",
    }

    health = client.get("/health").json()
    assert health["workspaces"] == 1
    assert health["last_checkpoint_at"].endswith("+00:00")


def test_score_for_an_unknown_workspace_says_what_to_do(client):
    response = client.post("/score", json={"workspace_id": "nobody", "rows": [{"a": 1}]})
    assert response.status_code == 404
    assert "POST /context/sync first" in response.json()["detail"]


def test_score_against_an_outdated_bundle_is_a_409(client):
    key = client.post("/context/sync", json=bundle_payload(SLUG)).json()["context_key"]
    rows = rows_of(SLUG, "validation")[:2]
    current = client.post("/score", json={"workspace_id": SLUG, "rows": rows, "context_key": key})
    assert current.status_code == 200
    assert current.json()["context_key"] == key

    newer = client.post("/context/sync", json=bundle_payload(SLUG, policy_version=2)).json()["context_key"]
    assert newer != key
    stale = client.post("/score", json={"workspace_id": SLUG, "rows": rows, "context_key": key})
    assert stale.status_code == 409
    assert "POST /context/sync" in stale.json()["detail"]


def test_unpersisted_bundle_is_served_but_never_checkpointed(client, worker):
    client.post("/context/sync", json=bundle_payload(SLUG))
    checkpoints = dict(worker.store.objects.blobs)
    live = client.post("/score", json={"workspace_id": SLUG, "rows": rows_of(SLUG, "validation")[:4]}).json()

    trial = bundle_payload(SLUG, workspace_id=f"arena:{SLUG}:8")
    trial["anchors"] = trial["anchors"][:8]
    synced = client.post("/context/sync", params={"persist": "false"}, json=trial).json()
    scored = client.post(
        "/score", json={"workspace_id": trial["workspace_id"], "rows": rows_of(SLUG, "validation")[:4]}
    )

    assert synced["persisted"] is False
    assert scored.status_code == 200
    assert worker.store.objects.blobs == checkpoints
    again = client.post("/score", json={"workspace_id": SLUG, "rows": rows_of(SLUG, "validation")[:4]}).json()
    assert again["scores"] == live["scores"]

    drill = client.post("/preemption/simulate").json()
    assert drill["zero_loss"] is True
    assert drill["bundles_restored"] == 1
    assert (
        client.post("/score", json={"workspace_id": trial["workspace_id"], "rows": [{}]}).status_code == 404
    )


def test_drill_survives_an_unpersisted_bundle_being_the_last_one_fitted(client):
    client.post("/context/sync", json=bundle_payload(SLUG))
    trial = bundle_payload(SLUG, workspace_id=f"arena:{SLUG}:8")
    trial["anchors"] = trial["anchors"][:8]
    client.post("/context/sync", params={"persist": "false"}, json=trial)
    client.post(
        "/score", json={"workspace_id": trial["workspace_id"], "rows": rows_of(SLUG, "validation")[:4]}
    )

    drill = client.post("/preemption/simulate")

    assert drill.status_code == 200
    assert drill.json()["zero_loss"] is True
    assert drill.json()["bundles_restored"] == 1


def test_more_than_ten_classes_is_a_422_with_the_limit(client):
    response = client.post("/context/sync", json=synthetic_payload(11))
    assert response.status_code == 422
    detail = response.json()["detail"][0]
    assert detail["type"] == "value_error"
    assert "the limit is 10" in detail["msg"]


@pytest.mark.parametrize("count", [0, 129])
def test_batch_size_limits(client, count):
    response = client.post("/score", json={"workspace_id": SLUG, "rows": [{"a": 1}] * count})
    assert response.status_code == 422


def test_unknown_fields_are_rejected(client):
    response = client.post("/context/sync", json=bundle_payload(SLUG) | {"surprise": 1})
    assert response.status_code == 422


def test_preemption_drill_restores_every_bundle(client):
    client.post("/context/sync", json=bundle_payload(SLUG))
    client.post("/context/sync", json=bundle_payload("cnc_yield_guard"))
    rows = rows_of(SLUG, "validation")[:4]
    before = client.post("/score", json={"workspace_id": SLUG, "rows": rows}).json()["scores"]

    drill = client.post("/preemption/simulate").json()
    after = client.post("/score", json={"workspace_id": SLUG, "rows": rows}).json()["scores"]

    assert drill["zero_loss"] is True
    assert drill["bundles_restored"] == 2
    assert drill["anchors_restored"] == 64
    assert drill["recovery_ms"] < 5000
    assert after == before
