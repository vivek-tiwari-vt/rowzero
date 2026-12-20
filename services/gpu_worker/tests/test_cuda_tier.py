"""Run on the Nebius GPU VM: GPU_EXECUTION_BACKEND=cuda pytest tests -v -m cuda --log-cli-level=INFO"""

import logging

import pytest

from adapters.tabular_foundation import select_engine
from checkpoint_store import CheckpointStore, MemoryObjects
from conftest import SLUGS, bundle_for, load_template, rows_of
from contracts import ENGINE_CUDA, GPUBatchScoreRequest
from worker import Worker

pytestmark = pytest.mark.cuda
FAILOVER_BUDGET_MS = 3000
log = logging.getLogger("cuda-tier")


@pytest.fixture(scope="module")
def cuda_worker():
    try:
        engine = select_engine("cuda")
    except RuntimeError as error:
        pytest.skip(str(error))
    return Worker(engine, CheckpointStore(MemoryObjects()))


def test_cuda_tier_reads_the_policy_text_itself(cuda_worker):
    synced = cuda_worker.sync(bundle_for("fintech_checkout"))
    assert synced.engine_used == ENGINE_CUDA
    assert synced.policy_predicates == []
    assert cuda_worker.engine.reads_policy_text is True


@pytest.mark.parametrize("slug", SLUGS)
def test_cuda_tier_scores_every_seed_workspace(cuda_worker, slug):
    template = load_template(slug)
    cuda_worker.sync(bundle_for(slug))
    rows = rows_of(slug, "validation")
    response = cuda_worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows))

    assert response.engine_used == ENGINE_CUDA
    assert response.gpu_vram_allocated_mb > 0
    assert response.gpu_device_name
    for row in response.scores:
        assert list(row.class_probabilities) == template["classes"]
        assert sum(row.class_probabilities.values()) == pytest.approx(1.0, abs=1e-4)
        if template["regression_column"]:
            assert row.quantiles["p10"] <= row.quantiles["p50"] <= row.quantiles["p90"]
    truth = [row[template["target_column"]] for row in template["validation"]]
    accuracy = sum(
        row.predicted_class == label for row, label in zip(response.scores, truth, strict=True)
    ) / len(truth)
    log.info("%s: validation accuracy %.3f, vram %s MB", slug, accuracy, response.gpu_vram_allocated_mb)


def test_cuda_what_if_latency_is_recorded(cuda_worker):
    slug = "fintech_checkout"
    cuda_worker.sync(bundle_for(slug))
    rows = (rows_of(slug, "validation") * 2)[:64]
    cuda_worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows[:1]))
    one = cuda_worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows[:1])).gpu_inference_ms
    batch = cuda_worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows)).gpu_inference_ms
    log.info("what-if latency: 1 row %s ms, 64 rows %s ms (target < 100 ms, decision log O-13)", one, batch)
    assert batch < FAILOVER_BUDGET_MS
