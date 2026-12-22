"""Nebius AI Cloud in memory, with the same states as the real client and every way it can let us down."""

import asyncio
from dataclasses import dataclass, field

from pydantic import SecretStr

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


@dataclass
class Machine:
    name: str
    kind: Kind
    spec: JobSpec | EndpointSpec
    state: State = "starting"
    code: str | None = None
    is_deleted: bool = False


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

    def live(self) -> list[Machine]:
        return [m for m in self.machines.values() if not m.is_deleted and m.state in LIVE]

    async def _start(self, kind: Kind, spec: JobSpec | EndpointSpec) -> str:
        await asyncio.sleep(self.delay_s)
        if self.refuse:
            raise Refused(self.refuse)
        remote_id = f"{kind}-{len(self.machines)}"
        self.machines[remote_id] = Machine(spec.name, kind, spec)
        if self.lose_answer:
            raise CloudError("answer lost")
        return remote_id

    async def start_job(self, spec: JobSpec) -> str:
        return await self._start("job", spec)

    async def start_endpoint(self, spec: EndpointSpec) -> str:
        return await self._start("endpoint", spec)

    def _reach(self) -> None:
        if self.is_down:
            raise CloudError("unreachable")

    def _reach_to_stop(self) -> None:
        self._reach()
        if self.stops_fail:
            raise CloudError("could not stop")

    def _remote(self, remote_id: str) -> Remote:
        m = self.machines[remote_id]
        if remote_id in self.cancelling:
            self.cancelling[remote_id] -= 1
            if self.cancelling[remote_id] < 0:
                m.state = "stopped"
                del self.cancelling[remote_id]
        if m.is_deleted:
            return Remote("stopped", "NotFound", kind=m.kind)
        address = "203.0.113.7:8000" if m.kind == "endpoint" and m.state == "running" else None
        return Remote(m.state, m.code, address, remote_id, m.name, m.kind)

    async def job_state(self, remote_id: str) -> Remote:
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
        self.secrets[name] = key
        return name

    async def remove_secret(self, secret_id: str) -> None:
        self.secrets.pop(secret_id, None)
