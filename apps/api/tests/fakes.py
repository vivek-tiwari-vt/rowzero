"""Nebius AI Cloud in memory, with the same states as the real client and every way it can let us down."""

import asyncio
import traceback
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from pydantic import SecretStr
from sqlalchemy import event
from sqlalchemy.pool import ConnectionPoolEntry, Pool

from app.services.own_ai.nebius_cloud import (
    CloudError,
    EndpointSpec,
    JobSpec,
    Kind,
    Refused,
    Remote,
    State,
)

LIVE = ("starting", "running")

# Database connections that are checked out, each with the task that took it.
TAKEN: dict[ConnectionPoolEntry, asyncio.Task | None] = {}
# What was waited for while the same task held one. `conftest` fails the test that leaves one here.
HELD_WHILE_WAITING: list[str] = []
event.listen(Pool, "checkout", lambda _, record, __: TAKEN.__setitem__(record, asyncio.current_task()))
event.listen(Pool, "checkin", lambda _, record: TAKEN.pop(record, None))


def waits_outside(what: str) -> None:
    """For a stand-in of something outside, when it is asked: a slow one must hold up no connection."""
    task = asyncio.current_task()
    if task and task in TAKEN.values():
        ours = [f"{f.filename.split('/app/')[-1]}:{f.lineno}" for f in _app_frames()]
        HELD_WHILE_WAITING.append(f"{what} from {' < '.join(ours)}")


def _app_frames() -> list[traceback.FrameSummary]:
    return [f for f in reversed(traceback.extract_stack()) if "/api/app/" in f.filename][:4]


@dataclass
class Machine:
    name: str
    kind: Kind
    spec: JobSpec | EndpointSpec
    state: State = "starting"
    code: str | None = None
    is_deleted: bool = False
    clock: Callable[[], datetime] | None = None
    # When it took a machine, and when it gave it back: what Nebius would bill.
    started: datetime | None = None
    ended: datetime | None = None

    def holds_a_machine(self) -> bool:
        """A job until its work ends; an endpoint until it is deleted or stopped."""
        over = ("stopped", "done", "failed") if self.kind == "job" else ("stopped",)
        return not self.is_deleted and self.state not in over

    def __setattr__(self, name: str, value: object) -> None:
        super().__setattr__(name, value)
        if name in ("state", "is_deleted") and self.clock and self.ended is None:
            if not self.holds_a_machine():
                self.ended = self.clock()


@dataclass
class FakeCloud:
    """`lose_answer` starts the machine and then fails the call; `is_down` fails every other call."""

    machines: dict[str, Machine] = field(default_factory=dict)
    secrets: dict[str, str] = field(default_factory=dict)
    lose_answer: bool = False
    refuse: str | None = None
    is_down: bool = False
    stops_fail: bool = False
    # How many times a cancelled job is still seen running, as CANCELLING is at Nebius.
    cancel_takes: int = 0
    cancelling: dict[str, int] = field(default_factory=dict)
    delay_s: float = 0.0
    stops_asked: int = 0
    clock: Callable[[], datetime] | None = None
    # The process dies after Nebius made the machine.
    crash: bool = False
    has_finish_times: bool = True
    on_state: Callable[[str], Awaitable[None]] | None = None
    secrets_stuck: bool = False

    def live(self) -> list[Machine]:
        return [m for m in self.machines.values() if not m.is_deleted and m.state in LIVE]

    async def _start(self, kind: Kind, spec: JobSpec | EndpointSpec) -> str:
        waits_outside("Nebius: start")
        if self.refuse:
            raise Refused(self.refuse)
        remote_id = f"{kind}-{len(self.machines)}"
        started = self.clock() if self.clock else None
        self.machines[remote_id] = Machine(spec.name, kind, spec, clock=self.clock, started=started)
        await asyncio.sleep(self.delay_s)
        if self.crash:
            raise RuntimeError("the process died")
        if self.lose_answer:
            raise CloudError("answer lost")
        return remote_id

    async def start_job(self, spec: JobSpec) -> str:
        return await self._start("job", spec)

    async def start_endpoint(self, spec: EndpointSpec) -> str:
        return await self._start("endpoint", spec)

    def _reach(self) -> None:
        waits_outside("Nebius")
        if self.is_down:
            raise CloudError("unreachable")

    def _reach_to_stop(self) -> None:
        self._reach()
        if self.stops_fail:
            raise CloudError("could not stop")

    def _end_at_time_limit(self, m: Machine) -> None:
        if m.kind == "job" and m.started and m.holds_a_machine():
            deadline = m.started + timedelta(hours=m.spec.timeout_hours)
            if self.clock() >= deadline:
                m.ended = deadline
                m.state, m.code = "failed", "TimeoutExceeded"

    def _remote(self, remote_id: str) -> Remote:
        m = self.machines[remote_id]
        self._end_at_time_limit(m)
        if remote_id in self.cancelling:
            self.cancelling[remote_id] -= 1
            if self.cancelling[remote_id] < 0:
                m.state = "stopped"
                del self.cancelling[remote_id]
        if m.is_deleted:
            return Remote("stopped", "NotFound", kind=m.kind)
        address = "https://endpoint.nebius.cloud" if m.kind == "endpoint" and m.state == "running" else None
        finished = m.ended if m.kind == "job" and self.has_finish_times else None
        return Remote(m.state, m.code, address, remote_id, m.name, m.kind, finished)

    async def job_state(self, remote_id: str) -> Remote:
        if self.on_state:
            await self.on_state(remote_id)
        self._reach()
        return self._remote(remote_id)

    endpoint_state = job_state

    async def stop_job(self, remote_id: str) -> None:
        self.stops_asked += 1
        self._reach_to_stop()
        if self.machines[remote_id].state not in LIVE:
            return
        if self.cancel_takes:
            self.cancelling.setdefault(remote_id, self.cancel_takes)
        else:
            self.machines[remote_id].state = "stopped"

    async def stop_endpoint(self, remote_id: str) -> None:
        self.stops_asked += 1
        self._reach_to_stop()
        self.machines[remote_id].is_deleted = True

    async def list_ours(self) -> list[Remote]:
        self._reach()
        return [self._remote(key) for key, m in self.machines.items() if not m.is_deleted]

    async def add_secret(self, name: str, key: str, value: SecretStr) -> str:
        waits_outside("Nebius: add secret")
        self.secrets[name] = key
        return name

    async def remove_secret(self, secret_id: str) -> None:
        self._reach()
        if self.secrets_stuck:
            raise CloudError("could not delete")
        self.secrets.pop(secret_id, None)
