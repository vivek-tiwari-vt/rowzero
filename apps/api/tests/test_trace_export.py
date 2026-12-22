"""The copy of our steps for Nebius Tracing, received by a local gRPC server over an open channel."""

import asyncio
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import grpc
import pytest
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
    ExportTraceServiceResponse,
)
from pydantic import SecretStr

from app.config import Settings
from app.schemas.seed import SeedTemplate
from app.services import trace_export
from app.services.trace_export import QUEUE, exporter
from app.services.tracing import recorder
from conftest import Api

KEYS = {
    "nebius_tracing_key": SecretStr("key-1"),
    "nebius_project_id": "project-1",
    "nebius_region": "eu-north1",
}


@dataclass
class Collector:
    refuse_with: grpc.StatusCode | None = None
    silent: asyncio.Event | None = None
    got: list[tuple[Any, dict[str, str]]] = field(default_factory=list)

    async def export(self, request: Any, context: grpc.aio.ServicerContext) -> Any:
        self.got.append((request, dict(context.invocation_metadata())))
        if self.silent:
            await self.silent.wait()
        if self.refuse_with:
            await context.abort(self.refuse_with, "no")
        return ExportTraceServiceResponse()

    def spans(self) -> list[Any]:
        return [s for request, _ in self.got for s in request.resource_spans[0].scope_spans[0].spans]


@pytest.fixture
def collector() -> Collector:
    return Collector()


@pytest.fixture
async def channel(collector: Collector) -> AsyncIterator[grpc.aio.Channel]:
    server = grpc.aio.server()
    method = grpc.unary_unary_rpc_method_handler(
        collector.export,
        request_deserializer=ExportTraceServiceRequest.FromString,
        response_serializer=ExportTraceServiceResponse.SerializeToString,
    )
    service = "opentelemetry.proto.collector.trace.v1.TraceService"
    server.add_generic_rpc_handlers((grpc.method_handlers_generic_handler(service, {"Export": method}),))
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    async with grpc.aio.insecure_channel(f"127.0.0.1:{port}") as opened:
        yield opened
    await server.stop(0)


@pytest.fixture
async def exporting(channel: grpc.aio.Channel) -> AsyncIterator[None]:
    exporter.start(Settings(_env_file=None, **KEYS), channel)
    yield
    collected = exporter.queue
    collected.clear()
    await exporter.stop()


def step(name: str = "check_order", **more: Any) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "trace_id": uuid.uuid4().hex,
        "parent_id": None,
        "name": name,
        "part": "api",
        "started_at": datetime(2026, 12, 22, 10, 0, 0, 123456, tzinfo=UTC),
        "duration_ms": 1.5,
        "error": None,
        "attributes": {},
        "workspace_id": uuid.uuid4(),
        "decision_id": uuid.uuid4(),
    } | more


async def test_ids_times_kinds_and_both_metadata_fields(exporting: None, collector: Collector) -> None:
    root = step("api_request", attributes={"route": "/workspaces/{slug}/score", "status": 200})
    child = step(
        "ai_call",
        parent_id=root["id"],
        trace_id=root["trace_id"],
        attributes={"model": "m-1", "finish_reason": "stop", "prompt_tokens": 3, "cost_usd": 0.5},
    )
    exporter.take([root, child])
    assert exporter.state() == ("needs_key", "The key is set. No steps have been accepted yet.")
    await exporter.send_once()
    [(request, metadata)] = collector.got
    assert metadata["authorization"] == "Bearer key-1" and metadata["iam-container"] == "project-1"
    resource = request.resource_spans[0].resource.attributes[0]
    assert (resource.key, resource.value.string_value) == ("service.name", "rowzero-api")
    first, second = collector.spans()
    assert first.trace_id.hex() == root["trace_id"] and first.span_id == root["id"].bytes[:8]
    assert second.parent_span_id == first.span_id and not first.parent_span_id
    assert first.start_time_unix_nano == 1_797_933_600_123_456_000
    assert first.end_time_unix_nano - first.start_time_unix_nano == 1_500_000
    assert (first.kind, second.kind, second.name) == (2, 3, "chat m-1")
    sent = {a.key: a.value for a in second.attributes}
    assert sent["gen_ai.request.model"].string_value == "m-1"
    assert sent["gen_ai.usage.input_tokens"].int_value == 3
    assert sent["gen_ai.response.finish_reasons"].array_value.values[0].string_value == "stop"
    assert "gen_ai.usage.output_tokens" not in sent
    assert exporter.state() == ("ready", "Timed steps are copied to Nebius Tracing.")


async def test_only_listed_attributes_and_the_errors_class_leave(
    exporting: None, collector: Collector
) -> None:
    secret = "ada@example.com"
    exporter.take(
        [step(error=f"ValueError: {secret} is wrong", attributes={"rows": 2, "note": secret, "app": "chat"})]
    )
    await exporter.send_once()
    [span] = collector.spans()
    assert (span.status.code, span.status.message) == (2, "ValueError")
    assert [a.key for a in span.attributes] == ["rows", "app"]
    assert secret not in str(collector.got[0][0])


async def test_it_is_off_without_all_three_settings() -> None:
    for missing in KEYS:
        exporter.start(Settings(_env_file=None, **{k: v for k, v in KEYS.items() if k != missing}))
        assert exporter.channel is None and exporter.task is None and recorder.on_written is None
    assert exporter.state() == ("needs_key", "Not connected: needs Nebius Tracing.")


async def test_unavailable_is_tried_again_and_refused_is_dropped(
    exporting: None, collector: Collector
) -> None:
    exporter.take([step()])
    collector.refuse_with = grpc.StatusCode.UNAVAILABLE
    waits = []
    for _ in range(8):
        await exporter.send_once()
        waits.append(exporter.wait_s)
    assert waits == [5, 10, 20, 40, 80, 160, 300, 300] and len(exporter.queue) == 1
    assert exporter.state()[0] == "failing"
    collector.refuse_with = grpc.StatusCode.PERMISSION_DENIED
    await exporter.send_once()
    assert not exporter.queue and exporter.wait_s == 5


async def test_a_full_queue_drops_the_oldest(exporting: None) -> None:
    steps = [step(name=f"n{i}") for i in range(QUEUE + 3)]
    exporter.take(steps)
    assert len(exporter.queue) == QUEUE and exporter.queue[0]["name"] == "n3"


async def test_a_server_that_never_answers_slows_nothing(
    api: Api, exporting: None, collector: Collector, templates: list[SeedTemplate]
) -> None:
    # The app's own start switched the exporter off, so it is started again around the running app.
    channel = exporter.channel
    exporter.start(Settings(_env_file=None, **KEYS), channel)
    collector.silent = asyncio.Event()
    exporter.take([step()])
    sending = asyncio.create_task(exporter.send_once())
    async with asyncio.timeout(10):
        rows = templates[0].stream[:5]
        scored = await api.client.post("/api/v1/workspaces/fintech_checkout/score", json={"rows": rows})
        assert scored.status_code == 200
        await recorder.flush()
    assert any(row["name"] == "check_order" for row in exporter.queue)
    collector.silent.set()
    await sending


async def test_recorded_steps_are_sent_in_the_background(
    api: Api,
    channel: grpc.aio.Channel,
    collector: Collector,
    templates: list[SeedTemplate],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(trace_export, "EVERY_S", 0.02)
    exporter.start(Settings(_env_file=None, **KEYS), channel)
    scored = await api.client.post(
        "/api/v1/workspaces/fintech_checkout/score", json={"rows": templates[0].stream[:1]}
    )
    assert scored.status_code == 200
    await recorder.flush()
    for _ in range(500):
        if "check_order" in [span.name for span in collector.spans()]:
            break
        await asyncio.sleep(0.01)
    assert "check_order" in [span.name for span in collector.spans()]


async def test_an_error_of_any_kind_drops_the_batch_and_shutting_down_goes_on(
    channel: grpc.aio.Channel,
) -> None:
    # A key with a line break makes grpc itself fail, with no status from a server.
    exporter.start(Settings(_env_file=None, **KEYS | {"nebius_tracing_key": SecretStr("key-1\n")}), channel)
    exporter.take([step()])
    await exporter.send_once()
    assert exporter.state()[0] == "failing" and not exporter.queue
    exporter.take([step()])
    await exporter.stop()
    assert exporter.channel is None


async def test_steps_cut_off_by_the_stop_go_out_with_the_last_try(
    channel: grpc.aio.Channel, collector: Collector, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(trace_export, "EVERY_S", 0.01)
    collector.silent = asyncio.Event()
    exporter.start(Settings(_env_file=None, **KEYS), channel)
    exporter.take([step() for _ in range(3)])
    for _ in range(500):
        if collector.got:
            break
        await asyncio.sleep(0.01)
    exporter.take([step()])
    held, collector.silent = collector.silent, None
    await exporter.stop()
    held.set()
    assert [len(request.resource_spans[0].scope_spans[0].spans) for request, _ in collector.got] == [3, 4]
