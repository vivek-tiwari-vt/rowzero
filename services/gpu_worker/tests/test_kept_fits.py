"""The fitted businesses an engine keeps (ADR-008).

The adapter's own `KumoEngine` runs here on a small stand-in for `sdm`, so what it keeps is tested
without NVIDIA's package. The last test needs the real models (`make test-gpu-kumo`).
"""

import zlib
from types import SimpleNamespace

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from hypothesis import example, given, settings
from hypothesis import strategies as st

from adapters import tabular_foundation
from checkpoint_store import CheckpointStore, MemoryObjects
from conftest import SLUGS, bundle_for, rows_of
from contracts import ENGINE_CPU, ENGINE_CUDA, GPUBatchScoreRequest, GPUContextBundle
from server import create_app
from test_tabular_adapter_contracts import synthetic_payload
from worker import UnknownWorkspace, Worker

ROWS = [{"x": 1.0, "y": -1.0, "kind": "kind_0"}, {"x": 11.0, "y": -9.0, "kind": "kind_1"}]


class Table:
    def __init__(self, data):
        self.data = data

    def drop_columns(self, name):
        return Table(self.data.drop(columns=name))

    def __getitem__(self, name):
        return Table(self.data[name])

    def to_pandas(self):
        return self.data


class Model:
    """Like sdm's: `fit` replaces the context, and the answers depend on all of it and on the row."""

    fits: list = []

    def __init__(self, task="classification", **_):
        self.task, self._cache = task, None

    def fit(self, x, y, **_):
        rows = len(x.data)
        self._cache = SimpleNamespace(data=(x.data, y.data), size=lambda: rows)  # one byte an example
        Model.fits.append(self.task)

    def predict(self, table):
        features, answers = self._cache.data
        seen = zlib.crc32((features.to_json() + answers.to_json()).encode())
        marks = [zlib.crc32(f"{seen}{row}".encode()) % 1000 / 1000 for row in table.data.to_numpy().tolist()]
        if self.task == "regression":
            low = [answers.mean() + mark for mark in marks]
            return Table(pd.DataFrame({"q100": low, "q500": low, "q900": low}))
        names = sorted(set(answers))
        return Table(pd.DataFrame([[1 + mark * place for place in range(len(names))] for mark in marks],
                                  columns=names))  # fmt: skip

    def clear(self):
        self._cache = None


@pytest.fixture
def fake_sdm(monkeypatch):
    sdm = SimpleNamespace(
        models=SimpleNamespace(KumoTabular=Model, KumoLabsTLP=Model),
        TableTensor=SimpleNamespace(from_pandas=lambda df, stypes, device: Table(df)),
    )
    torch = SimpleNamespace(
        Generator=lambda device: SimpleNamespace(manual_seed=lambda seed: None),
        cuda=SimpleNamespace(get_device_name=lambda index: "a GPU", memory_allocated=lambda: 0),
    )
    monkeypatch.setattr(tabular_foundation, "sdm", sdm)
    monkeypatch.setattr(tabular_foundation, "torch", torch)
    Model.fits = []


class Forgetful(tabular_foundation.KumoEngine):
    """Fits for every request."""

    def fitted(self, context):
        return False


def worker_on(engine) -> Worker:
    return Worker(engine, CheckpointStore(MemoryObjects()))


def business(name: str, hybrid: bool = False, taught: int = 0) -> GPUContextBundle:
    payload = synthetic_payload(2) | {"workspace_id": name}
    if hybrid:
        payload |= {"task_type": "hybrid", "regression_column": "delay"}
        for number, anchor in enumerate(payload["anchors"]):
            anchor["row_data"]["delay"] = float(number)
    payload["anchors"] += [payload["anchors"][0] | {"label": "class_1"}] * taught
    return GPUContextBundle.model_validate(payload)


def scores(worker: Worker, name: str):
    return worker.score(GPUBatchScoreRequest(workspace_id=name, rows=ROWS)).scores


def names_kept(worker: Worker) -> list[str]:
    return [kept[0] for kept in worker.engine.kept.values()]


@pytest.fixture
def keeping(fake_sdm) -> Worker:
    return worker_on(tabular_foundation.KumoEngine(cuda=False))


def test_two_businesses_taking_turns_are_each_fitted_once(keeping):
    keeping.sync(business("a"))
    keeping.sync(business("b"))
    first = scores(keeping, "a"), scores(keeping, "b")
    assert (scores(keeping, "a"), scores(keeping, "b")) == first
    assert Model.fits == ["classification"] * 2


def test_an_engine_with_room_for_one_fits_at_every_turn_as_before(fake_sdm):
    worker = worker_on(tabular_foundation.KumoEngine(cuda=True))
    worker.sync(business("a"))
    worker.sync(business("b"))
    for name in ["a", "b", "b"]:
        scores(worker, name)
    assert len(Model.fits) == 4
    assert names_kept(worker) == ["b"]
    # The GPU tier holds the model itself, never a copy with a second context.
    assert next(iter(worker.engine.kept.values()))[1] is worker.engine.classifier


def test_tlp_counts_observed_labels_before_evicting_or_starting_a_second_model(fake_sdm):
    worker = worker_on(tabular_foundation.KumoEngine(cuda=True))
    with TestClient(create_app(worker)) as client:
        eight = synthetic_payload(8) | {"class_descriptions": synthetic_payload(10)["class_descriptions"]}
        synced = client.post("/context/sync", json=eight)
        assert synced.status_code == 200 and synced.json()["engine_used"] == ENGINE_CUDA
        assert synced.json()["unobserved_classes"] == ["class_8", "class_9"]
        nine = synthetic_payload(9)
        check = {
            "task": "classification",
            "column_kinds": nine["column_kinds"],
            "rows": [a["row_data"] for a in nine["anchors"]],
            "answers": [a["label"] for a in nine["anchors"]],
            "ask": ROWS,
        }
        for path, body in (("/context/sync", nine), ("/fit-predict", check)):
            refused = client.post(path, json=body)
            assert refused.status_code == 422 and refused.headers["X-RowZero-Error"] == "tlp_class_limit"
            assert "8 observed classes" in refused.json()["detail"]
        assert worker.checker is None
        assert names_kept(worker) == worker.held() == [eight["workspace_id"]]
        assert Model.fits == ["classification"]
        amounts = check | {"task": "regression", "answers": list(range(len(check["rows"])))}
        assert client.post("/fit-predict", json=amounts).status_code == 200


def test_tlp_refuses_a_ten_class_cpu_checkpoint_only_when_scored(keeping):
    bundle = GPUContextBundle.model_validate(synthetic_payload(10))
    assert keeping.sync(bundle).engine_used == ENGINE_CPU
    worker = Worker(tabular_foundation.KumoEngine(cuda=True), keeping.store)
    with TestClient(create_app(worker)) as client:
        assert worker.held() == [bundle.workspace_id]
        response = client.post("/score", json={"workspace_id": bundle.workspace_id, "rows": ROWS})
        assert response.status_code == 422 and response.headers["X-RowZero-Error"] == "tlp_class_limit"


def test_a_changed_bundle_is_fitted_again_and_takes_the_old_ones_place(keeping):
    keeping.sync(business("a"))
    before = scores(keeping, "a")
    keeping.sync(business("a", taught=3))
    after = scores(keeping, "a")

    alone = worker_on(Forgetful(cuda=False))
    alone.sync(business("a", taught=3))
    assert after == scores(alone, "a") != before
    assert names_kept(keeping) == ["a"]


def test_the_ninth_business_pushes_out_the_least_recently_used(keeping):
    for number in range(8):
        keeping.sync(business(f"b{number}"))
    scores(keeping, "b0")
    keeping.sync(business("b8"))
    assert sorted(names_kept(keeping)) == [f"b{number}" for number in (0, 2, 3, 4, 5, 6, 7, 8)]
    fitted = len(Model.fits)
    scores(keeping, "b0")
    assert len(Model.fits) == fitted
    scores(keeping, "b1")
    assert len(Model.fits) == fitted + 1


def test_a_business_without_a_number_never_gets_anothers(keeping):
    keeping.sync(business("hybrid", hybrid=True))
    keeping.sync(business("plain"))
    assert scores(keeping, "plain")[0].quantiles is None
    assert scores(keeping, "hybrid")[0].quantiles is not None
    assert [kept[2] is None for kept in keeping.engine.kept.values()] == [True, False]


def test_every_size_of_a_comparison_shares_one_place_beside_the_live_fit(keeping):
    for name in ["a", "arena:a:25", "arena:a:26", "arena:b:25"]:
        keeping.sync(business(name))
    assert names_kept(keeping) == ["a", "arena:a", "arena:b"]
    fitted = len(Model.fits)
    scores(keeping, "arena:a:26")
    assert len(Model.fits) == fitted


def test_big_fits_push_out_the_least_recently_used_and_the_newest_always_stays(keeping, monkeypatch):
    examples = len(business("a").anchors)
    monkeypatch.setattr(tabular_foundation, "KEEP_CPU_BYTES", 2 * examples)
    for name in "abc":
        keeping.sync(business(name))
    assert names_kept(keeping) == ["b", "c"]
    keeping.sync(business("big", taught=2 * examples))
    assert names_kept(keeping) == ["big"]
    assert scores(keeping, "big")


def test_forgetting_lets_the_rows_go_and_keeps_the_weights(keeping):
    keeping.engine.keep = 1  # the model itself holds the rows
    keeping.sync(business("a", hybrid=True))
    models = keeping.engine.classifier, keeping.engine.regressor
    keeping.restore()
    assert [model._cache for model in models] == [None, None]
    scores(keeping, "a")
    assert (keeping.engine.classifier, keeping.engine.regressor) == models


def test_dropping_and_restoring_leave_nothing_kept(keeping):
    for name in "ab":
        keeping.sync(business(name))
    keeping.drop("a")
    assert names_kept(keeping) == []
    scores(keeping, "b")
    keeping.restore()
    assert names_kept(keeping) == []
    fitted = len(Model.fits)
    scores(keeping, "b")
    assert len(Model.fits) == fitted + 1


def test_the_drill_really_fits_again_and_only_the_live_business(keeping):
    for name in "ab":
        keeping.sync(business(name))
    scores(keeping, "a")
    fitted = len(Model.fits)
    keeping.simulate_preemption()
    assert (names_kept(keeping), len(Model.fits)) == (["a"], fitted + 1)


steps = st.lists(
    st.tuples(st.sampled_from(["sync", "score", "teach", "drop", "restore"]), st.integers(0, 2)),
    max_size=20,
)


@settings(max_examples=60, deadline=None)
@given(steps=steps)
@example(steps=[("sync", 0), ("teach", 2), ("score", 0)])  # a number from another business's regressor
def test_keeping_fits_never_changes_a_score(steps):
    with pytest.MonkeyPatch.context() as monkeypatch:
        fake_sdm.__wrapped__(monkeypatch)
        keeping = worker_on(tabular_foundation.KumoEngine(cuda=False))
        keeping.engine.keep = 2  # three businesses, so one is pushed out again and again
        forgetful = worker_on(Forgetful(cuda=False))
        taught = [0, 0, 0]
        for step, number in steps:
            name = f"b{number}"
            answers = []
            for worker in (keeping, forgetful):
                if step in ("sync", "teach"):
                    worker.sync(business(name, hybrid=number != 1, taught=taught[number] + (step == "teach")))
                elif step == "drop":
                    worker.drop(name)
                elif step == "restore":
                    worker.restore()
                else:
                    try:
                        answers.append(scores(worker, name))
                    except UnknownWorkspace:
                        answers.append(None)
            taught[number] += step == "teach"
            assert answers[:1] == answers[1:]


def test_nvidias_kept_fits_answer_exactly_as_fresh_ones(engine):
    if engine.label != ENGINE_CPU:
        pytest.skip("needs NVIDIA's CPU models (make test-gpu-kumo)")
    kept, fresh = worker_on(engine.spare()), worker_on(engine.spare())
    fresh.engine.keep = 1  # the fitted model itself, never a copy

    def answers(worker, slug):
        request = GPUBatchScoreRequest(workspace_id=slug, rows=rows_of(slug, "validation")[:3])
        return worker.score(request).scores

    wanted = {}
    for slug in SLUGS:
        fresh.sync(bundle_for(slug))
        wanted[slug] = answers(fresh, slug)
    for slug in SLUGS:
        kept.sync(bundle_for(slug))
    fit, kept.engine.fit = kept.engine.fit, None  # from here on, a fit would fail
    for slug in SLUGS * 2:
        assert answers(kept, slug) == wanted[slug], slug
    kept.engine.fit = fit
