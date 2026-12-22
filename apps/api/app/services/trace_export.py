"""A copy of our stored steps for Nebius Tracing, over OTLP/gRPC. Our own `spans` table stays the truth.

Only the attributes in `SENT` leave, none of which holds content; no business or order id, and of an error
only its class name.
"""

import asyncio
import logging
from collections import deque
from datetime import UTC, datetime, timedelta
from typing import Any

import grpc
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
    ExportTraceServiceResponse,
)
from opentelemetry.proto.common.v1.common_pb2 import AnyValue, ArrayValue, KeyValue
from opentelemetry.proto.resource.v1.resource_pb2 import Resource
from opentelemetry.proto.trace.v1.trace_pb2 import ResourceSpans, ScopeSpans, Span, Status

from app.config import Settings
from app.schemas.apps import State
from app.services.activity import utc
from app.services.tracing import recorder

EXPORT = "/opentelemetry.proto.collector.trace.v1.TraceService/Export"
EVERY_S = 5.0
LONGEST_WAIT_S = 300.0
CALL_TIMEOUT_S = 10.0
LAST_TRY_S = 2.0
BATCH = 512
QUEUE = 5_000
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
RETRIED = frozenset(
    {
        grpc.StatusCode.UNAVAILABLE,
        grpc.StatusCode.DEADLINE_EXCEEDED,
        grpc.StatusCode.ABORTED,
        grpc.StatusCode.CANCELLED,
        grpc.StatusCode.OUT_OF_RANGE,
        grpc.StatusCode.DATA_LOSS,
    }
)
SENT = (
    "route",
    "method",
    "status",
    "rows",
    "orders",
    "at_import",
    "engine",
    "model",
    "role",
    "finish_reason",
    "prompt_tokens",
    "completion_tokens",
    "cost_usd",
    "app",
    "problem",
)
CLIENT = ("ai_call", "model_compute", "send_to_app", "web_search")
logger = logging.getLogger(__name__)


def _value(value: Any) -> AnyValue | None:
    if isinstance(value, bool):
        return AnyValue(bool_value=value)
    if isinstance(value, int):
        return AnyValue(int_value=value)
    if isinstance(value, float):
        return AnyValue(double_value=value)
    if isinstance(value, str):
        return AnyValue(string_value=value)
    if isinstance(value, list):
        return AnyValue(array_value=ArrayValue(values=[_value(item) for item in value]))
    return None


def _pairs(attributes: dict[str, Any]) -> list[KeyValue]:
    return [
        KeyValue(key=key, value=sent)
        for key, value in attributes.items()
        if (sent := _value(value)) is not None
    ]


def to_span(row: dict[str, Any]) -> Span:
    """One stored step as OpenTelemetry names it."""
    attributes = {key: value for key, value in row["attributes"].items() if key in SENT}
    name = row["name"]
    kind = Span.SPAN_KIND_INTERNAL
    if name == "api_request":
        kind = Span.SPAN_KIND_SERVER
    elif name in CLIENT:
        kind = Span.SPAN_KIND_CLIENT
    if name == "ai_call":
        model = attributes.get("model")
        name = f"chat {model}"
        reason = attributes.get("finish_reason")
        attributes |= {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "nebius",
            "gen_ai.request.model": model,
            "gen_ai.usage.input_tokens": attributes.get("prompt_tokens"),
            "gen_ai.usage.output_tokens": attributes.get("completion_tokens"),
            "gen_ai.response.finish_reasons": [reason] if reason else None,
        }
    start = (utc(row["started_at"]) - EPOCH) // timedelta(microseconds=1) * 1000
    error = row["error"]
    return Span(
        trace_id=bytes.fromhex(row["trace_id"]),
        span_id=row["id"].bytes[:8],
        parent_span_id=row["parent_id"].bytes[:8] if row["parent_id"] else b"",
        name=name,
        kind=kind,
        start_time_unix_nano=start,
        end_time_unix_nano=start + int(row["duration_ms"] * 1e6),
        attributes=_pairs(attributes),
        status=Status(code=Status.STATUS_CODE_ERROR, message=error.split(":")[0]) if error else None,
    )


def request_of(rows: list[dict[str, Any]]) -> ExportTraceServiceRequest:
    resource = Resource(attributes=_pairs({"service.name": "rowzero-api"}))
    spans = ScopeSpans(spans=[to_span(row) for row in rows])
    return ExportTraceServiceRequest(resource_spans=[ResourceSpans(resource=resource, scope_spans=[spans])])


class TraceExport:
    """Off unless the key, the project and the region are all set. Nothing that records a step waits for it."""

    def __init__(self) -> None:
        self.channel: grpc.aio.Channel | None = None
        self.queue: deque[dict[str, Any]] = deque(maxlen=QUEUE)
        self.task: asyncio.Task | None = None
        self.accepted: bool | None = None
        self.wait_s = self.next_wait_s = EVERY_S

    def start(self, settings: Settings, channel: grpc.aio.Channel | None = None) -> None:
        """`channel` is for tests; otherwise a TLS channel to the project's region is opened."""
        self.__init__()
        key = settings.nebius_tracing_key.get_secret_value()
        if not (key and settings.nebius_project_id and settings.nebius_region):
            return
        self.metadata = (
            ("authorization", f"Bearer {key}"),
            ("iam-container", settings.nebius_project_id),
        )
        self.channel = channel or grpc.aio.secure_channel(
            f"write.tracing.{settings.nebius_region}.nebius.cloud:443", grpc.ssl_channel_credentials()
        )
        self.export = self.channel.unary_unary(
            EXPORT,
            request_serializer=ExportTraceServiceRequest.SerializeToString,
            response_deserializer=ExportTraceServiceResponse.FromString,
        )
        recorder.on_written = self.take
        self.task = asyncio.create_task(self._run())

    def take(self, rows: list[dict[str, Any]]) -> None:
        """Queues stored steps; when full, the oldest fall out."""
        self.queue.extend(rows)

    async def send_once(self, timeout_s: float = CALL_TIMEOUT_S) -> None:
        """Sends the oldest queued steps, at most 512, and sets how long to wait before the next call."""
        rows = [self.queue.popleft() for _ in range(min(BATCH, len(self.queue)))]
        if not rows:
            return
        try:
            answer = await self.export(request_of(rows), metadata=self.metadata, timeout=timeout_s)
        except grpc.aio.AioRpcError as error:
            self.accepted = False
            if error.code() in RETRIED:
                # Back in front of what came since; the queue keeps the newest when it overflows.
                self.queue = deque([*rows, *self.queue], maxlen=QUEUE)
                # 5, 10, 20 ... 300 seconds between tries.
                self.wait_s = min(self.next_wait_s, LONGEST_WAIT_S)
                self.next_wait_s = self.wait_s * 2
                logger.warning("Nebius Tracing could not be reached: %s", error.code().name)
            else:
                self.wait_s = self.next_wait_s = EVERY_S
                logger.warning("Nebius Tracing refused %d steps: %s", len(rows), error.code().name)
            return
        except asyncio.CancelledError:
            # Cut off by `stop`, whose last try sends them.
            self.queue = deque([*rows, *self.queue], maxlen=QUEUE)
            raise
        except Exception as error:  # noqa: BLE001
            # Only the class: the text can repeat the key, as for one with a line break.
            self.accepted = False
            self.wait_s = self.next_wait_s = EVERY_S
            logger.warning("%d steps could not be sent and were dropped: %s", len(rows), type(error).__name__)
            return
        rejected = answer.partial_success.rejected_spans
        if rejected:
            logger.warning("Nebius Tracing rejected %d of %d steps", rejected, len(rows))
        self.accepted = rejected < len(rows)
        self.wait_s = self.next_wait_s = EVERY_S

    def state(self) -> State:
        if not self.channel:
            return State("needs_key", "Not connected: needs Nebius Tracing.")
        if self.accepted is None:
            return State("needs_key", "The key is set. No steps have been accepted yet.")
        if not self.accepted:
            return State("failing", "Nebius Tracing did not accept the last steps.")
        return State("ready", "Timed steps are copied to Nebius Tracing.")

    async def stop(self) -> None:
        if not self.channel:
            return
        recorder.on_written = None
        self.task.cancel()
        await asyncio.gather(self.task, return_exceptions=True)
        await self.send_once(LAST_TRY_S)
        await self.channel.close()
        self.channel = None

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(self.wait_s)
            await self.send_once()


exporter = TraceExport()
