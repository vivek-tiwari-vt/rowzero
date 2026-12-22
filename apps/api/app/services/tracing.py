"""Runs and their timed steps, kept in memory and written in batches.

A run is one thing done (one order checked, one API request); steps time what happens inside it and need no
argument passed down, also across `await`, `asyncio.create_task` and `asyncio.to_thread`:

    with recorder.run("check_order", part="api", workspace_id=workspace.id) as run:
        with recorder.step("ask_model", part="model") as step:
            step.set(rows=1)
        with recorder.step("save", part="database"):
            await session.commit()
        run.decision_id = decision.id  # stamped on every step of the run

A step outside any run, or started after its run has ended, is dropped. Names and parts must be in `StepName`
and `Part` of schemas/record.py. Attributes hold figures and stored names, never contents of a row or prompt
text. Raise an error with a `for_record` attribute when its message must not be stored.
"""

import asyncio
import logging
import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager, nullcontext
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta
from time import perf_counter
from typing import Any

from pydantic import ValidationError
from sqlalchemy import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import Span

BUFFER_CAP = 5_000
FLUSH_S = 1.0
ERROR_CHARS = 200
logger = logging.getLogger(__name__)


def describe(error: BaseException) -> str:
    """`type: message`, cut short. Messages that repeat what was sent in are left out."""
    brief = getattr(error, "for_record", None)
    if brief is None:
        if isinstance(error, ValidationError):
            brief = f"{error.error_count()} invalid value(s)"
        elif isinstance(error, SQLAlchemyError):
            brief = "the database refused or did not answer"
        else:
            brief = error
    return f"{type(error).__name__}: {brief}"[:ERROR_CHARS]


class Trace:
    def __init__(self, workspace_id: uuid.UUID | None, decision_id: uuid.UUID | None) -> None:
        self.id = uuid.uuid4().hex
        self.workspace_id = workspace_id
        self.decision_id = decision_id
        self.rows: list[dict[str, Any]] = []
        self.open = True


class Step:
    def __init__(self, trace: Trace | None, parent_id: uuid.UUID | None, name: str, part: str) -> None:
        self.id = uuid.uuid4()
        self.trace = trace
        self.parent_id = parent_id
        self.name = name
        self.part = part
        self.attributes: dict[str, Any] = {}
        self.error: str | None = None

    def set(self, **attributes: Any) -> None:
        self.attributes.update(attributes)

    def row(self, started_at: datetime, duration_ms: float) -> dict[str, Any]:
        return {
            "id": self.id,
            "trace_id": self.trace.id,
            "parent_id": self.parent_id,
            "name": self.name,
            "part": self.part,
            "started_at": started_at,
            "duration_ms": duration_ms,
            "error": self.error,
            "attributes": self.attributes,
        }


class Run(Step):
    """The first step of a trace. Its business and order may be set once they are known."""

    abandoned = False

    @property
    def trace_id(self) -> str:
        return self.trace.id

    @property
    def workspace_id(self) -> uuid.UUID | None:
        return self.trace.workspace_id

    @workspace_id.setter
    def workspace_id(self, value: uuid.UUID | None) -> None:
        self.trace.workspace_id = value

    @property
    def decision_id(self) -> uuid.UUID | None:
        return self.trace.decision_id

    @decision_id.setter
    def decision_id(self, value: uuid.UUID | None) -> None:
        self.trace.decision_id = value


_current: ContextVar[Step | None] = ContextVar("step", default=None)


def _open_step() -> Step | None:
    step = _current.get()
    return step if step is not None and step.trace.open else None


def current_trace_id() -> str | None:
    step = _open_step()
    return step.trace.id if step else None


class Recorder:
    def __init__(self) -> None:
        self.buffer: list[dict[str, Any]] = []
        self.dropped = 0
        self.lock = threading.Lock()
        self.sessions: async_sessionmaker[AsyncSession] | None = None
        self.writing: asyncio.Lock | None = None
        self.stopping: asyncio.Event | None = None
        self.task: asyncio.Task | None = None

    @contextmanager
    def run(
        self,
        name: str,
        *,
        part: str,
        workspace_id: uuid.UUID | None = None,
        decision_id: uuid.UUID | None = None,
    ) -> Iterator[Run]:
        """Always a new trace, also inside another run."""
        run = Run(Trace(workspace_id, decision_id), None, name, part)
        rows: list[dict[str, Any]] = []
        try:
            with self._timed(run, rows):
                yield run
        finally:
            run.trace.open = False
            if not run.abandoned:
                self._keep(run.trace, rows + run.trace.rows)

    def step(self, name: str, *, part: str):
        parent = _open_step()
        if parent is None:
            return nullcontext(Step(None, None, name, part))
        return self._timed(Step(parent.trace, parent.id, name, part), parent.trace.rows)

    def add_step(self, name: str, part: str, duration_ms: float, **attributes: Any) -> None:
        """A step measured elsewhere that has just ended."""
        parent = _open_step()
        if parent is None:
            return
        step = Step(parent.trace, parent.id, name, part)
        step.set(**attributes)
        started_at = datetime.now(UTC) - timedelta(milliseconds=duration_ms)
        self._collect(step.row(started_at, duration_ms), parent.trace.rows)

    @contextmanager
    def _timed(self, step: Step, rows: list[dict[str, Any]]) -> Iterator[Step]:
        token = _current.set(step)
        started_at, started = datetime.now(UTC), perf_counter()
        try:
            yield step
        except Exception as error:
            step.error = step.error or describe(error)
            raise
        finally:
            duration_ms = (perf_counter() - started) * 1000
            _current.reset(token)
            row = step.row(started_at, duration_ms)
            if isinstance(step, Run):
                rows.append(row)
            else:
                self._collect(row, rows)

    def _collect(self, row: dict[str, Any], rows: list[dict[str, Any]]) -> None:
        """Holds a step with its run; one that ends after its run goes straight to the buffer."""
        trace = _current.get().trace
        if not trace.open:
            self._keep(trace, [row])
        elif len(rows) < BUFFER_CAP:
            rows.append(row)
        else:
            with self.lock:
                self.dropped += 1

    def _keep(self, trace: Trace, rows: list[dict[str, Any]]) -> None:
        for row in rows:
            row["workspace_id"], row["decision_id"] = trace.workspace_id, trace.decision_id
        with self.lock:
            room = BUFFER_CAP - len(self.buffer)
            self.buffer.extend(rows[:room])
            self.dropped += max(0, len(rows) - room)

    async def flush(self) -> None:
        """Writes what is waiting. Never raises: a batch that fails twice is logged and dropped."""
        if self.sessions is None:
            return
        async with self.writing:
            with self.lock:
                batch, self.buffer = self.buffer, []
                dropped, self.dropped = self.dropped, 0
            if dropped:
                logger.warning("%d steps were dropped because the buffer was full", dropped)
            if not batch:
                return
            for attempt in (1, 2):
                try:
                    async with self.sessions() as session:
                        await session.execute(insert(Span), batch)
                        await session.commit()
                    return
                except Exception:
                    if attempt == 2:
                        logger.exception("%d steps could not be written and were dropped", len(batch))

    def start(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self.sessions = sessions
        self.writing, self.stopping = asyncio.Lock(), asyncio.Event()
        self.task = asyncio.create_task(self._every_second())

    async def stop(self) -> None:
        self.stopping.set()
        await self.task
        await self.flush()
        self.sessions = None

    async def _every_second(self) -> None:
        while not self.stopping.is_set():
            try:
                await asyncio.wait_for(self.stopping.wait(), FLUSH_S)
            except TimeoutError:
                await self.flush()


recorder = Recorder()


class RecordRequests:
    """ASGI middleware: one `api_request` run and one access log line for each request.

    The route is the pattern below the API prefix. Assets and /health are not recorded, nor is an event stream unless something was timed inside it.
    """

    def __init__(self, app, prefix: str) -> None:
        self.app = app
        self.prefix = prefix
        self.log = logging.getLogger("app.requests")

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope["path"]
        is_asset = path.startswith(f"{self.prefix}/assets/")
        status, is_stream, started = 500, False, perf_counter()

        async def sending(message) -> None:
            nonlocal status, is_stream
            if message["type"] == "http.response.start":
                status = message["status"]
                content_type = dict(message.get("headers", [])).get(b"content-type", b"")
                is_stream = content_type.startswith(b"text/event-stream")
            await send(message)

        skipped = is_asset or path == f"{self.prefix}/health"
        with nullcontext() if skipped else recorder.run("api_request", part="api") as run:
            try:
                await self.app(scope, receive, sending)
            except Exception as error:
                if run:
                    # Unexpected errors can quote what was sent, and this line is open to every visitor.
                    run.error = type(error).__name__
                raise
            finally:
                route = "assets" if is_asset else getattr(scope.get("route"), "path", "unmatched")
                if run:
                    run.set(route=route, method=scope["method"], status=status)
                    run.abandoned = is_stream and not run.trace.rows
                self.log.info(
                    "request",
                    extra={
                        "route": route,
                        "status": status,
                        "ms": round((perf_counter() - started) * 1000, 1),
                    },
                )
