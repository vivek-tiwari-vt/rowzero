"""Work nobody waits for is not done: `X-Wait-S` says how long the caller does."""

import threading
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from conftest import bundle_payload, rows_of
from server import create_app
from worker import Overdue, turn

SLUG = "fintech_checkout"
RUN = {"column_kinds": {"x": "numeric"}, "rows": [{"x": 1}, {"x": 2}], "ask": [{"x": 1}]}
CALLS = {
    "/context/sync": ("lock", bundle_payload(SLUG, policy_version=2)),
    "/score": ("lock", {"workspace_id": SLUG, "rows": rows_of(SLUG, "validation")[:1]}),
    "/fit-predict": ("check_lock", RUN | {"task": "classification", "answers": ["a", "b"]}),
}


@pytest.fixture
def client(worker):
    with TestClient(create_app(worker)) as running:
        running.post("/context/sync", json=bundle_payload(SLUG))
        yield running


def in_background(send) -> tuple[threading.Thread, list]:
    answered = []
    thread = threading.Thread(target=lambda: answered.append(send()), daemon=True)
    thread.start()
    return thread, answered


@pytest.mark.parametrize("path", CALLS)
def test_a_call_whose_caller_gave_up_does_nothing(client, worker, monkeypatch, path):
    lock, body = CALLS[path]
    # Fitting or predicting on this one fails.
    monkeypatch.setattr(worker, "engine", SimpleNamespace(reads_policy_text=False))
    with getattr(worker, lock):
        started = time.monotonic()
        thread, answered = in_background(lambda: client.post(path, json=body, headers={"X-Wait-S": "0.1"}))
        thread.join(2)  # given up while the lock is still held
        assert not thread.is_alive()
    assert time.monotonic() - started >= 0.1
    [answer] = answered
    assert answer.status_code == 503
    assert "nothing was done" in answer.json()["detail"]
    assert worker.checker is None


@pytest.mark.parametrize("header", [{}, {"X-Wait-S": "soon"}, {"X-Wait-S": "-1"}, {"X-Wait-S": "0"},
                                    {"X-Wait-S": "inf"}, {"X-Wait-S": "nan"}])  # fmt: skip
def test_a_call_that_does_not_say_waits(client, worker, header):
    with worker.lock:
        thread, answered = in_background(
            lambda: client.post("/score", json=CALLS["/score"][1], headers=header)
        )
        thread.join(0.15)
        assert thread.is_alive()
    thread.join(30)
    assert answered[0].status_code == 200


def test_a_removal_happens_even_after_its_caller_gave_up(client, worker):
    with worker.lock:
        thread, answered = in_background(
            lambda: client.delete(f"/context/{SLUG}", headers={"X-Wait-S": "0.05"})
        )
        thread.join(0.15)
        assert thread.is_alive()
    thread.join(30)
    assert answered[0].status_code == 204
    assert worker.contexts == {}


def test_a_turn_that_comes_too_late_is_not_taken_and_the_lock_is_free_again():
    lock = threading.Lock()
    with pytest.raises(Overdue), turn(lock, time.monotonic() - 1):
        raise AssertionError("the work was done")
    assert not lock.locked()
