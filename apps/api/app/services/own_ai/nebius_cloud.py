"""The only client of Nebius AI Cloud. It translates and nothing more; `rentals.py` decides what to start.

Nothing here has run against the real service yet.
"""

import shlex
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal, Protocol

from pydantic import SecretStr

from app.config import Settings

State = Literal["starting", "running", "done", "failed", "stopped"]
Kind = Literal["job", "endpoint"]

PREFIX = "rowzero-"
TRAINING_IMAGE = "docker.io/axolotlai/axolotl:main-20260309-py3.11-cu128-2.9.1"
SERVING_IMAGE = "vllm/vllm-openai:v0.18.0-cu130"
SERVING_PORT = 8000
# `timeout` alone does not cover fetching a sign-in token, which by default may take 15 minutes.
WITHIN = {"timeout": 20, "auth_timeout": 20}
# gpu -> platform. Only the L40S platform and preset are confirmed by the documentation. The other four names are
# not: a wrong one is refused as `NoPreset` before anything is started. Their presets are read from Nebius.
PLATFORMS = {
    "l40s": "gpu-l40s-a",
    "rtx6000": "gpu-rtx6000",
    "h100": "gpu-h100-sxm",
    "h200": "gpu-h200-sxm",
    "b200": "gpu-b200-sxm",
}
PRESETS = {"gpu-l40s-a": "1gpu-8vcpu-32gb"}
STATES: dict[str, State] = {
    "STATE_UNSPECIFIED": "starting",
    "PROVISIONING": "starting",
    "STARTING": "starting",
    "IMAGE_PULLING": "starting",
    "RUNNING": "running",
    # On the way out, but still holding a machine.
    "CANCELLING": "running",
    "STOPPING": "running",
    "DELETING": "running",
    "COMPLETED": "done",
    "FAILED": "failed",
    "ERROR": "failed",
    "CANCELLED": "stopped",
    "STOPPED": "stopped",
}
# gRPC codes that say for certain that nothing was created.
REFUSALS = {
    "INVALID_ARGUMENT": "InvalidArgument",
    "UNAUTHENTICATED": "Unauthenticated",
    "PERMISSION_DENIED": "PermissionDenied",
    "NOT_FOUND": "NotFound",
    "FAILED_PRECONDITION": "FailedPrecondition",
    "RESOURCE_EXHAUSTED": "NotEnoughResources",
}


class CloudError(Exception):
    """Nebius did not give a usable answer: a machine may or may not be running."""


class Refused(CloudError):
    """Nebius said no, so nothing was started. `code` is a short stored name."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Remote:
    """What Nebius says about one machine. `code` is Nebius's own, such as `ContainerFailed`."""

    state: State
    code: str | None = None
    address: str | None = None
    remote_id: str | None = None
    name: str = ""
    kind: Kind = "job"
    # When a job's work ended; endpoints have no such time.
    finished_at: datetime | None = None


@dataclass(frozen=True)
class JobSpec:
    """A training run. `run` names the folder `runs/<run>` in the bucket, which holds `in/train.py`."""

    gpu: str
    run: str
    disk_gb: int
    secrets: dict[str, str] = field(default_factory=dict)
    name: str = ""
    timeout_hours: int = 1


@dataclass(frozen=True)
class EndpointSpec:
    """A trained model kept answering. `token` is what a caller must send; only the caller keeps it."""

    gpu: str
    run: str
    disk_gb: int
    base: str
    revision: str
    token: SecretStr
    secrets: dict[str, str] = field(default_factory=dict)
    name: str = ""


def serving_args(spec: EndpointSpec) -> str:
    return shlex.join(
        ["--model", spec.base, "--revision", spec.revision, "--enable-lora", "--max-lora-rank", "16"]
        + ["--lora-modules", "own=/own/adapter", "--host", "0.0.0.0", "--port", str(SERVING_PORT)]
    )


class Cloud(Protocol):
    """`secrets` in a spec maps an environment variable to the id that `add_secret` returned."""

    async def start_job(self, spec: JobSpec) -> str: ...
    async def job_state(self, remote_id: str) -> Remote: ...
    async def stop_job(self, remote_id: str) -> None: ...
    async def start_endpoint(self, spec: EndpointSpec) -> str: ...
    async def endpoint_state(self, remote_id: str) -> Remote: ...
    async def stop_endpoint(self, remote_id: str) -> None: ...
    async def list_ours(self) -> list[Remote]: ...
    async def add_secret(self, name: str, key: str, value: SecretStr) -> str: ...
    async def remove_secret(self, secret_id: str) -> None: ...


def _status_code(error: Exception) -> str:
    code = getattr(getattr(error, "status", None), "code", None)
    return getattr(code, "name", "")


@contextmanager
def _translated(*, gone_is_fine: bool = False) -> Iterator[None]:
    try:
        yield
    except Exception as error:
        code = _status_code(error)
        if gone_is_fine and code == "NOT_FOUND":
            return
        if code in REFUSALS:
            raise Refused(REFUSALS[code]) from error
        # The library's text can quote the request, so only the class name travels on.
        raise CloudError(type(error).__name__) from error


def _remote(resource: object, kind: Kind) -> Remote:
    status = resource.status
    details = status.state_details
    endpoints = list(status.public_endpoints)
    return Remote(
        STATES.get(status.state.name, "starting"),
        (details.code or None) if details else None,
        endpoints[0] if endpoints else None,
        resource.metadata.id,
        resource.metadata.name,
        kind,
        getattr(status, "finished_at", None),
    )


class NebiusCloud:
    def __init__(self, settings: Settings) -> None:
        from nebius.api.nebius.ai import v1 as ai
        from nebius.api.nebius.common.v1 import ResourceMetadata
        from nebius.api.nebius.compute import v1 as compute
        from nebius.api.nebius.secretstash import v1 as stash
        from nebius.sdk import SDK

        token = settings.nebius_iam_token.get_secret_value()
        sign_in = (
            {"credentials": token}
            if token
            else {
                "service_account_private_key_file_name": settings.nebius_private_key_path,
                "service_account_public_key_id": settings.nebius_public_key_id,
                "service_account_id": settings.nebius_service_account_id,
            }
        )
        self._sdk = SDK(user_agent_prefix="rowzero/3.0", **sign_in)
        self._ai, self._compute, self._stash, self._metadata = ai, compute, stash, ResourceMetadata
        self._project = settings.nebius_project_id
        self._bucket = settings.nebius_bucket_id
        self._jobs = ai.JobServiceClient(self._sdk)
        self._endpoints = ai.EndpointServiceClient(self._sdk)
        self._platforms = compute.PlatformServiceClient(self._sdk)
        self._secrets = stash.SecretServiceClient(self._sdk)

    async def _preset(self, platform: str) -> str:
        """The smallest one-GPU preset of a platform."""
        if platform in PRESETS:
            return PRESETS[platform]
        try:
            with _translated():
                listed = await self._platforms.list(
                    self._compute.ListPlatformsRequest(parent_id=self._project, page_size=100), **WITHIN
                )
        except Refused:
            raise
        except CloudError as error:
            # Nothing has been asked to start yet, so this is no lost answer.
            raise Refused("PlatformsUnknown") from error
        for item in listed.items:
            if item.metadata.name == platform:
                one = [preset for preset in item.spec.presets if preset.resources.gpu_count == 1]
                if one:
                    return min(one, key=lambda preset: preset.resources.vcpu_count).name
        raise Refused("NoPreset")

    async def _machine(self, types: object, prefix: str, spec: JobSpec | EndpointSpec) -> dict[str, object]:
        """What a job and an endpoint ask for in the same way."""
        platform = PLATFORMS[spec.gpu]
        secret_ref = getattr(types, f"{prefix}__MysteryBoxSecretRef")
        variable = getattr(types, f"{prefix}__EnvironmentVariable")
        disk = getattr(types, f"{prefix}__DiskSpec")
        return {
            "platform": platform,
            "preset": await self._preset(platform),
            "disk": disk(
                type=self._compute.DiskSpec__DiskType.NETWORK_SSD, size_bytes=spec.disk_gb * 1024**3
            ),
            "environment_variables": [
                variable(name=name, mysterybox_secret=secret_ref(secret_id=secret_id))
                for name, secret_id in spec.secrets.items()
            ],
            # Without it the machine has no way to download the model.
            "public_ip": True,
        }

    async def start_job(self, spec: JobSpec) -> str:
        ai = self._ai
        volume = ai.JobSpec__VolumeMount(
            source=self._bucket,
            source_path=f"runs/{spec.run}",
            container_path="/run_data",
            mode=ai.JobSpec__VolumeMount__Mode.READ_WRITE,
        )
        request = ai.CreateJobRequest(
            metadata=self._metadata(parent_id=self._project, name=spec.name),
            spec=ai.JobSpec(
                image=TRAINING_IMAGE,
                container_command="python3",
                args="/run_data/in/train.py /run_data",
                volumes=[volume],
                timeout=timedelta(hours=spec.timeout_hours),
                restart_attempts=0,
                **await self._machine(ai, "JobSpec", spec),
            ),
        )
        with _translated():
            # A retry after a lost answer could rent a second machine.
            operation = await self._jobs.create(request, retries=0, **WITHIN)
        return operation.resource_id

    async def start_endpoint(self, spec: EndpointSpec) -> str:
        ai = self._ai
        volume = ai.EndpointSpec__VolumeMount(
            source=self._bucket,
            source_path=f"runs/{spec.run}/out",
            container_path="/own",
            mode=ai.EndpointSpec__VolumeMount__Mode.READ_ONLY,
        )
        port = ai.EndpointSpec__Port(
            container_port=SERVING_PORT, protocol=ai.EndpointSpec__Port__Protocol.HTTP
        )
        request = ai.CreateEndpointRequest(
            metadata=self._metadata(parent_id=self._project, name=spec.name),
            spec=ai.EndpointSpec(
                image=SERVING_IMAGE,
                args=serving_args(spec),
                volumes=[volume],
                ports=[port],
                auth_token=spec.token.get_secret_value(),
                **await self._machine(ai, "EndpointSpec", spec),
            ),
        )
        with _translated():
            operation = await self._endpoints.create(request, retries=0, **WITHIN)
        return operation.resource_id

    async def job_state(self, remote_id: str) -> Remote:
        return await self._state(self._jobs, self._ai.GetJobRequest(id=remote_id), "job")

    async def endpoint_state(self, remote_id: str) -> Remote:
        return await self._state(self._endpoints, self._ai.GetEndpointRequest(id=remote_id), "endpoint")

    async def _state(self, client: object, request: object, kind: Kind) -> Remote:
        try:
            with _translated():
                return _remote(await client.get(request, **WITHIN), kind)
        except Refused as error:
            if error.code != "NotFound":
                # Being refused a look says nothing about the machine.
                raise CloudError(error.code) from error
            return Remote("stopped", "NotFound", kind=kind)

    async def stop_job(self, remote_id: str) -> None:
        with _translated(gone_is_fine=True):
            await self._jobs.cancel(self._ai.CancelJobRequest(id=remote_id), **WITHIN)

    async def stop_endpoint(self, remote_id: str) -> None:
        """Deletes it: a stopped endpoint keeps its disk, and a new start gets a new name anyway."""
        with _translated(gone_is_fine=True):
            await self._endpoints.delete(self._ai.DeleteEndpointRequest(id=remote_id), **WITHIN)

    async def list_ours(self) -> list[Remote]:
        found = []
        for client, request, kind in (
            (self._jobs, self._ai.ListJobsRequest, "job"),
            (self._endpoints, self._ai.ListEndpointsRequest, "endpoint"),
        ):
            page = ""
            while True:
                with _translated():
                    listed = await client.list(
                        request(parent_id=self._project, page_size=100, page_token=page), **WITHIN
                    )
                found += [
                    _remote(item, kind) for item in listed.items if item.metadata.name.startswith(PREFIX)
                ]
                page = listed.next_page_token
                if not page:
                    break
        return found

    async def add_secret(self, name: str, key: str, value: SecretStr) -> str:
        stash = self._stash
        version = stash.SecretVersionSpec(
            payload=[stash.Payload(key=key, string_value=value.get_secret_value())]
        )
        request = stash.CreateSecretRequest(
            metadata=self._metadata(parent_id=self._project, name=name),
            spec=stash.SecretSpec(secret_version=version),
        )
        with _translated():
            operation = await self._secrets.create(request, **WITHIN)
            # A job that names the secret before it exists would fail.
            await operation.wait(**WITHIN)
        return operation.resource_id

    async def remove_secret(self, secret_id: str) -> None:
        with _translated(gone_is_fine=True):
            await self._secrets.delete(self._stash.DeleteSecretRequest(id=secret_id), **WITHIN)

    async def aclose(self) -> None:
        await self._sdk.close()
