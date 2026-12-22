import os
import signal
import socket
import subprocess
import sys
import time
import uuid
from pathlib import Path

import httpx
import numpy as np
import pytest

from checkpoint_store import CheckpointStore, MemoryObjects, S3Objects
from conftest import bundle_for, bundle_payload, rows_of
from contracts import GPUBatchScoreRequest
from worker import Worker

WORKER_DIR = Path(__file__).resolve().parents[1]
RECOVERY_BUDGET_S = 5
S3_ENV = {
    "S3_ENDPOINT_URL": os.environ.get("S3_ENDPOINT_URL", "http://localhost:9000"),
    "S3_ACCESS_KEY_ID": os.environ.get("S3_ACCESS_KEY_ID", "rowzero_local"),
    "S3_SECRET_ACCESS_KEY": os.environ.get("S3_SECRET_ACCESS_KEY", "rowzero_local_secret"),
    "S3_BUCKET_NAME": "rowzero-checkpoints-test",
    "S3_REGION": "us-east-1",
}
SLUGS = ["fintech_checkout", "supply_chain_tariff"]


def probabilities(worker: Worker, slug: str) -> np.ndarray:
    response = worker.score(GPUBatchScoreRequest(workspace_id=slug, rows=rows_of(slug, "validation")[:8]))
    return np.array([list(row.class_probabilities.values()) for row in response.scores])


def test_restart_restores_every_bundle_from_the_store(engine):
    objects = MemoryObjects()
    first = Worker(engine, CheckpointStore(objects))
    for slug in SLUGS:
        first.sync(bundle_for(slug))
    before = {slug: probabilities(first, slug) for slug in SLUGS}

    started = time.perf_counter()
    restarted = Worker(engine, CheckpointStore(objects))
    assert restarted.restore() == len(SLUGS)
    after = {slug: probabilities(restarted, slug) for slug in SLUGS}
    elapsed = time.perf_counter() - started

    assert elapsed < RECOVERY_BUDGET_S
    assert {name: context.key for name, context in restarted.contexts.items()} == {
        name: context.key for name, context in first.contexts.items()
    }
    for slug in SLUGS:
        np.testing.assert_allclose(after[slug], before[slug], atol=1e-6)


def test_flush_rewrites_a_checkpoint_that_went_missing(engine):
    objects = MemoryObjects()
    worker = Worker(engine, CheckpointStore(objects))
    worker.sync(bundle_for(SLUGS[0]))
    objects.blobs.clear()

    assert worker.flush() == 1
    assert Worker(engine, CheckpointStore(objects)).restore() == 1


def test_a_failed_checkpoint_write_is_reported_and_the_bundle_still_served(engine):
    class BrokenObjects(MemoryObjects):
        def put(self, key: str, body: bytes) -> None:
            raise OSError("store is down")

    worker = Worker(engine, CheckpointStore(BrokenObjects()))
    assert worker.sync(bundle_for(SLUGS[0])).persisted is False
    assert list(worker.contexts) == [SLUGS[0]]


def s3_reachable() -> bool:
    host, _, port = S3_ENV["S3_ENDPOINT_URL"].removeprefix("http://").removeprefix("https://").partition(":")
    try:
        with socket.create_connection((host, int(port or 80)), timeout=1):
            return True
    except OSError:
        return False


needs_s3 = pytest.mark.skipif(not s3_reachable(), reason="local S3 store is not running (make infra-up)")


@pytest.fixture
def s3_objects():
    objects = S3Objects(
        endpoint_url=S3_ENV["S3_ENDPOINT_URL"],
        access_key=S3_ENV["S3_ACCESS_KEY_ID"],
        secret_key=S3_ENV["S3_SECRET_ACCESS_KEY"],
        bucket=S3_ENV["S3_BUCKET_NAME"],
        region=S3_ENV["S3_REGION"],
    )
    yield objects
    for key in objects.keys(""):
        objects.client.delete_object(Bucket=objects.bucket, Key=key)


@pytest.mark.s3
@needs_s3
def test_bundles_round_trip_through_the_real_s3_store(engine, s3_objects):
    odd_name = f"team a/b?c#{uuid.uuid4().hex[:6]}"
    store = CheckpointStore(s3_objects)
    first = Worker(engine, store)
    first.sync(bundle_for(SLUGS[0], workspace_id=odd_name))
    first.sync(bundle_for(SLUGS[1]))

    restarted = Worker(engine, CheckpointStore(s3_objects))
    assert restarted.restore() == 2
    assert set(restarted.contexts) == {odd_name, SLUGS[1]}
    assert restarted.contexts[odd_name].key == first.contexts[odd_name].key
    assert store.label == "s3://rowzero-checkpoints-test"


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def start_server(port: int) -> subprocess.Popen:
    process = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=WORKER_DIR,
        env=os.environ | S3_ENV | {"GPU_EXECUTION_BACKEND": "auto"},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        try:
            if httpx.get(f"http://127.0.0.1:{port}/health", timeout=1).status_code == 200:
                return process
        except httpx.TransportError:
            pass
        try:
            process.wait(timeout=0.2)
            break
        except subprocess.TimeoutExpired:
            continue
    process.kill()
    raise AssertionError("worker did not start")


@pytest.mark.s3
@needs_s3
def test_sigterm_flushes_to_s3_and_a_new_process_recovers(s3_objects):
    """A real SIGTERM to a real server process, then a cold start that reads the checkpoint back."""
    slug = SLUGS[0]
    rows = rows_of(slug, "validation")[:6]
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    first = start_server(port)
    try:
        assert httpx.post(f"{base}/context/sync", json=bundle_payload(slug), timeout=60).status_code == 200
        before = httpx.post(f"{base}/score", json={"workspace_id": slug, "rows": rows}, timeout=60).json()

        for key in s3_objects.keys(""):
            s3_objects.client.delete_object(Bucket=s3_objects.bucket, Key=key)
        assert s3_objects.keys("") == []

        signalled = time.perf_counter()
        first.send_signal(signal.SIGTERM)
        # uvicorn finishes the shutdown step, then re-raises the signal, so the exit status is -SIGTERM.
        assert first.wait(timeout=RECOVERY_BUDGET_S) in (0, -signal.SIGTERM)
        flush_seconds = time.perf_counter() - signalled
    finally:
        if first.poll() is None:
            first.kill()

    assert flush_seconds < RECOVERY_BUDGET_S
    assert s3_objects.keys("") == [f"contexts/{slug}.json"]

    second = start_server(port)
    try:
        health = httpx.get(f"{base}/health", timeout=5).json()
        assert health["workspaces"] == 1
        assert health["last_restore_ms"] < RECOVERY_BUDGET_S * 1000
        after = httpx.post(f"{base}/score", json={"workspace_id": slug, "rows": rows}, timeout=60).json()
    finally:
        second.send_signal(signal.SIGTERM)
        second.wait(timeout=RECOVERY_BUDGET_S)

    assert after["engine_used"] == before["engine_used"]
    for old, new in zip(before["scores"], after["scores"], strict=True):
        assert new["predicted_class"] == old["predicted_class"]
        assert new["p_safe"] == pytest.approx(old["p_safe"], abs=1e-6)
