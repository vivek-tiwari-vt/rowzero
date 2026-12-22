import threading

import pytest
from fastapi.testclient import TestClient

from conftest import bundle_payload, feature_kinds, load_template, rows_of
from contracts import FitPredictRequest
from server import create_app

SLUG = "fintech_checkout"


@pytest.fixture
def client(worker):
    with TestClient(create_app(worker)) as running:
        yield running


def request_for(task: str, answers: list, rows: list[dict], kinds: dict, ask: int = 5) -> dict:
    template = load_template(SLUG)
    return {
        "task": task,
        "column_kinds": kinds,
        "rows": rows,
        "answers": answers,
        "ask": rows_of(SLUG, "validation")[:ask],
        "natural_language_policy": template["natural_language_policy"],
    }


def examples() -> tuple[list[dict], list[str], dict]:
    template = load_template(SLUG)
    target = template["target_column"]
    rows = template["anchors"]
    return (
        [{k: v for k, v in r.items() if k != target} for r in rows],
        [r[target] for r in rows],
        feature_kinds(template),
    )


def test_names_alone(client):
    rows, labels, kinds = examples()
    body = client.post("/fit-predict", json=request_for("classification", labels, rows, kinds)).json()
    assert sorted(body["classes"]) == sorted(set(labels)) and body["quantiles"] is None
    assert len(body["chances"]) == 5
    assert all(sum(row) == pytest.approx(1, abs=1e-4) for row in body["chances"])


def test_numbers_alone(client):
    rows, _, kinds = examples()
    amounts = [float(row["cart_total_usd"]) for row in rows]
    kinds = {name: kind for name, kind in kinds.items() if name != "cart_total_usd"}
    body = client.post("/fit-predict", json=request_for("regression", amounts, rows, kinds)).json()
    assert body["classes"] is None and len(body["quantiles"]) == 5
    assert all(low <= middle <= high for low, middle, high in body["quantiles"])


def test_checks_do_not_wait_for_the_lock_that_answers_live_orders(worker):
    rows, labels, kinds = examples()
    request = FitPredictRequest.model_validate(request_for("classification", labels, rows, kinds))
    asked = threading.Thread(target=worker.fit_predict, args=(request,), daemon=True)
    with worker.lock:
        asked.start()
        asked.join(timeout=30)
        assert not asked.is_alive()


def test_nothing_is_kept_and_the_live_context_answers_as_before(client, worker):
    client.post("/context/sync", json=bundle_payload(SLUG))
    live = {"workspace_id": SLUG, "rows": rows_of(SLUG, "validation")[:6]}
    before = client.post("/score", json=live).json()["scores"]
    checkpoints, fitted = dict(worker.store.objects.blobs), worker.live_key

    rows, labels, kinds = examples()
    shuffled = labels[::-1]
    assert (
        client.post("/fit-predict", json=request_for("classification", shuffled, rows, kinds)).status_code
        == 200
    )

    assert worker.checker is not worker.engine
    assert (worker.live_key, worker.store.objects.blobs, len(worker.contexts)) == (fitted, checkpoints, 1)
    assert client.post("/score", json=live).json()["scores"] == before


@pytest.mark.parametrize(
    "change",
    [{"answers": [1.0]}, {"rows": []}, {"ask": []}],
    ids=["answers that do not fit", "no rows", "nothing to ask"],
)
def test_a_request_outside_the_limits_is_refused(client, change):
    rows, labels, kinds = examples()
    body = request_for("classification", labels, rows, kinds) | change
    assert client.post("/fit-predict", json=body).status_code == 422


def holds_rows(engine) -> bool:
    # NVIDIA's tiers keep their rows in the models, the stand-in on itself.
    if not hasattr(engine, "classifier"):
        return bool(vars(engine))
    return any(
        model is not None and model._cache is not None for model in (engine.classifier, engine.regressor)
    )


def test_dropping_a_workspace_also_clears_the_engine_that_checks(client, worker):
    rows, labels, kinds = examples()
    client.post("/fit-predict", json=request_for("classification", labels, rows, kinds))
    assert holds_rows(worker.checker)
    worker.drop(SLUG)
    assert not holds_rows(worker.checker)
    again = client.post("/fit-predict", json=request_for("classification", labels, rows, kinds))
    assert again.status_code == 200
