"""The translation to the Nebius library's own messages, and the bucket. No request leaves the machine."""

import io
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from types import SimpleNamespace

import grpc
import pytest
from nebius.api.nebius.ai import v1 as ai
from nebius.api.nebius.common.v1 import ResourceMetadata
from pydantic import SecretStr

from app.config import Settings
from app.services.own_ai.bucket import Bucket, Pair, Question
from app.services.own_ai.nebius_cloud import (
    STATES,
    WITHIN,
    CloudError,
    EndpointSpec,
    JobSpec,
    NebiusCloud,
    Refused,
)

ENDPOINT = EndpointSpec(
    gpu="l40s", run="r1", disk_gb=50, base="org/model", revision="abc", token=SecretStr("sesame"), name="n"
)


def failing(code: grpc.StatusCode) -> Exception:
    error = RuntimeError("text that may quote a request")
    error.status = SimpleNamespace(code=code)
    return error


class Service:
    """Stands in for one of the library's service clients."""

    def __init__(self, answer: object) -> None:
        self.answer = answer
        self.calls: list[tuple[object, dict]] = []

    async def _call(self, request: object, **options: object) -> object:
        self.calls.append((request, options))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    create = get = cancel = delete = list = _call


def offer(
    gpu: str, count: int = 1, mode: ai.Hardware__PurchasingMode = ai.Hardware__PurchasingMode.PAYG
) -> ai.Hardware:
    return ai.Hardware(selector=f"{gpu}:{count}", gpu_model=gpu, gpu_count=count, purchasing_modes=[mode])


@pytest.fixture
async def cloud() -> AsyncIterator[NebiusCloud]:
    made = NebiusCloud(
        Settings(
            _env_file=None,
            nebius_iam_token="t",
            nebius_project_id="project-1",
            nebius_region="eu-north1",
            nebius_bucket_id="b-1",
        )
    )
    l40s = offer("l40s")
    l40s.payg_vcpu, l40s.payg_memory_gib = 8, 32
    made._hardware = Service(ai.ListHardwareResponse(items=[l40s]))
    yield made
    await made.aclose()


def test_every_state_nebius_has_is_translated_and_only_ended_ones_count_as_ended() -> None:
    names = {state.name for enum in (ai.JobStatus__State, ai.EndpointStatus__State) for state in enum}
    assert names == set(STATES)
    ended = {name for name, ours in STATES.items() if ours in ("done", "failed", "stopped")}
    assert ended == {"COMPLETED", "FAILED", "ERROR", "CANCELLED", "STOPPED"}


async def test_a_job_is_asked_for_once_with_its_folder_and_limits(cloud: NebiusCloud) -> None:
    cloud._jobs = service = Service(SimpleNamespace(resource_id="job-1"))
    spec = JobSpec(gpu="l40s", run="r1", disk_gb=50, secrets={"HF_TOKEN": "s-1"}, name="rowzero-job-1")
    assert await cloud.start_job(spec) == "job-1"
    [(request, options)] = service.calls
    assert options == {"retries": 0, **WITHIN}
    assert WITHIN["auth_timeout"] == 20
    assert (request.metadata.parent_id, request.metadata.name) == ("project-1", "rowzero-job-1")
    asked = request.spec
    [(lookup, limits)] = cloud._hardware.calls
    assert isinstance(lookup, ai.ListHardwareRequest)
    assert (lookup.parent_id, lookup.region, limits) == ("project-1", "eu-north1", WITHIN)
    assert list(asked.gpu) == ["l40s:1"]
    assert (asked.platform, asked.preset, asked.restart_attempts) == ("", "", 0)
    assert asked.timeout.total_seconds() == 3600
    assert asked.args == "/run_data/in/train.py /run_data"
    assert (asked.volumes[0].source, asked.volumes[0].source_path) == ("b-1", "runs/r1")
    assert asked.volumes[0].mode == ai.JobSpec__VolumeMount__Mode.READ_WRITE
    assert asked.disk.size_bytes == 50 * 1024**3 and asked.public_ip
    assert asked.image == "docker.io/axolotlai/axolotl:main-20260309-py3.11-cu128-2.9.1"
    assert asked.environment_variables[0].mysterybox_secret.secret_id == "s-1"


async def test_an_endpoint_serves_the_adapter_behind_its_token(cloud: NebiusCloud) -> None:
    cloud._endpoints = service = Service(SimpleNamespace(resource_id="e-1"))
    assert await cloud.start_endpoint(ENDPOINT) == "e-1"
    [(request, options)] = service.calls
    assert options == {"retries": 0, **WITHIN}
    assert list(request.spec.gpu) == ["l40s:1"]
    assert not request.spec.platform and not request.spec.preset
    assert request.spec.volumes[0].mode == ai.EndpointSpec__VolumeMount__Mode.READ_ONLY
    assert request.spec.auth_token == "sesame" and [p.container_port for p in request.spec.ports] == [8000]
    assert request.spec.args == (
        "--model org/model --revision abc --enable-lora --max-lora-rank 16 "
        "--lora-modules own=/own/adapter --host 0.0.0.0 --port 8000"
    )
    assert "sesame" not in repr(ENDPOINT)


async def test_a_refusal_is_told_apart_from_a_lost_answer(cloud: NebiusCloud) -> None:
    cloud._jobs = Service(failing(grpc.StatusCode.RESOURCE_EXHAUSTED))
    with pytest.raises(Refused) as refused:
        await cloud.start_job(JobSpec(gpu="l40s", run="r", disk_gb=1))
    assert refused.value.code == "NotEnoughResources"
    cloud._jobs = Service(failing(grpc.StatusCode.DEADLINE_EXCEEDED))
    with pytest.raises(CloudError) as lost:
        await cloud.start_job(JobSpec(gpu="l40s", run="r", disk_gb=1))
    assert not isinstance(lost.value, Refused) and "quote" not in str(lost.value)


async def test_only_not_found_means_a_machine_is_gone(cloud: NebiusCloud) -> None:
    cloud._jobs = Service(failing(grpc.StatusCode.NOT_FOUND))
    assert (await cloud.job_state("j")).state == "stopped"
    await cloud.stop_job("j")
    assert [options for _, options in cloud._jobs.calls] == [WITHIN, WITHIN]
    cloud._jobs = Service(failing(grpc.StatusCode.PERMISSION_DENIED))
    with pytest.raises(CloudError):
        await cloud.job_state("j")
    with pytest.raises(CloudError):
        await cloud.stop_job("j")


async def test_a_job_resource_is_read_into_our_few_words(cloud: NebiusCloud) -> None:
    job = ai.Job(
        metadata=ResourceMetadata(id="j-1", name="rowzero-job-1"),
        status=ai.JobStatus(
            state=ai.JobStatus__State.ERROR, state_details=ai.JobStateDetails(code="StartFailed")
        ),
    )
    cloud._jobs = Service(job)
    remote = await cloud.job_state("j-1")
    assert (remote.state, remote.code, remote.remote_id) == ("failed", "StartFailed", "j-1")
    assert remote.finished_at is None
    job.status.finished_at = datetime(2026, 12, 21, 12, 30, tzinfo=UTC)
    assert (await cloud.job_state("j-1")).finished_at == datetime(2026, 12, 21, 12, 30, tzinfo=UTC)


class Pages(Service):
    """Answers a list request with the page its token asks for."""

    async def _call(self, request: object, **options: object) -> object:
        self.calls.append((request, options))
        return self.answer[request.page_token]

    list = _call


def named(kind: type, id: str, name: str, **status: object) -> object:
    return kind(metadata=ResourceMetadata(id=id, name=name), **status)


async def test_every_page_of_our_machines_is_listed_and_no_one_elses(cloud: NebiusCloud) -> None:
    running = ai.JobStatus(state=ai.JobStatus__State.RUNNING)
    up = ai.EndpointStatus(state=ai.EndpointStatus__State.RUNNING, public_endpoints=["203.0.113.7:8000"])
    cloud._jobs = Pages(
        {
            "": ai.ListJobsResponse(
                items=[named(ai.Job, "j1", "rowzero-job-a", status=running)], next_page_token="2"
            ),
            "2": ai.ListJobsResponse(items=[named(ai.Job, "j2", "someone-else", status=running)]),
        }
    )
    cloud._endpoints = Pages(
        {"": ai.ListEndpointsResponse(items=[named(ai.Endpoint, "e1", "rowzero-endpoint-a", status=up)])}
    )
    assert [(m.kind, m.remote_id, m.state) for m in await cloud.list_ours()] == [
        ("job", "j1", "running"),
        ("endpoint", "e1", "running"),
    ]
    assert len(cloud._jobs.calls) == 2
    assert [options for _, options in cloud._jobs.calls + cloud._endpoints.calls] == [WITHIN] * 3


async def test_an_endpoint_is_read_and_deleted(cloud: NebiusCloud) -> None:
    address = "https://example.nebius.cloud"
    up = ai.EndpointStatus(
        state=ai.EndpointStatus__State.RUNNING,
        public_endpoints=[
            "203.0.113.7:8000",
            "http://203.0.113.7:8000",
            "tls://example:443",
            "https://wrong.example.net",
            f"{address}/",
        ],
    )
    cloud._endpoints = Service(named(ai.Endpoint, "e1", "rowzero-endpoint-a", status=up))
    remote = await cloud.endpoint_state("e1")
    assert (remote.state, remote.address) == ("running", address)
    await cloud.stop_endpoint("e1")
    assert cloud._endpoints.calls[-1][0].id == "e1"
    assert [options for _, options in cloud._endpoints.calls] == [WITHIN, WITHIN]


async def test_endpoint_waits_for_https_instead_of_sending_credentials_in_cleartext(
    cloud: NebiusCloud,
) -> None:
    up = ai.EndpointStatus(
        state=ai.EndpointStatus__State.RUNNING, public_endpoints=["203.0.113.7:8000", "http://example"]
    )
    cloud._endpoints = Service(named(ai.Endpoint, "e1", "rowzero-endpoint-a", status=up))
    assert (await cloud.endpoint_state("e1")).address is None


async def test_only_the_approved_gpu_count_model_and_purchase_mode_can_start(cloud: NebiusCloud) -> None:
    cloud._hardware.answer.items.extend(
        [offer("h100", count=8), offer("h100", mode=ai.Hardware__PurchasingMode.PVM_MARKET)]
    )
    cloud._jobs = jobs = Service(SimpleNamespace(resource_id="job-1"))
    spec = JobSpec(gpu="h100", run="r", disk_gb=50)
    with pytest.raises(Refused) as refused:
        await cloud.start_job(spec)
    assert refused.value.code == "NoPreset" and jobs.calls == []
    cloud._hardware.answer.items.append(offer("h100"))
    assert await cloud.start_job(spec) == "job-1"
    [(request, _)] = jobs.calls
    assert list(request.spec.gpu) == ["h100:1"]


async def test_no_endpoint_starts_if_the_project_does_not_offer_its_gpu(cloud: NebiusCloud) -> None:
    cloud._hardware = Service(ai.ListHardwareResponse(items=[]))
    cloud._endpoints = endpoints = Service(SimpleNamespace(resource_id="e-1"))
    with pytest.raises(Refused) as refused:
        await cloud.start_endpoint(ENDPOINT)
    assert refused.value.code == "NoPreset" and endpoints.calls == []


@pytest.mark.parametrize("vcpu,memory", [(0, 0), (8, 0), (0, 32), (16, 96), (16, 32), (8, 64)])
async def test_unpriced_l40s_offers_cannot_start_a_job_or_endpoint(
    cloud: NebiusCloud, vcpu: int, memory: int
) -> None:
    [item] = cloud._hardware.answer.items
    item.payg_vcpu, item.payg_memory_gib = vcpu, memory
    cloud._jobs = jobs = Service(SimpleNamespace(resource_id="job-1"))
    cloud._endpoints = endpoints = Service(SimpleNamespace(resource_id="e-1"))
    with pytest.raises(Refused, match="NoPreset"):
        await cloud.start_job(JobSpec(gpu="l40s", run="r", disk_gb=50))
    with pytest.raises(Refused, match="NoPreset"):
        await cloud.start_endpoint(ENDPOINT)
    assert jobs.calls == endpoints.calls == []


async def test_a_failed_hardware_lookup_is_refused_before_creation(cloud: NebiusCloud) -> None:
    cloud._hardware = Service(failing(grpc.StatusCode.UNAVAILABLE))
    cloud._jobs = jobs = Service(SimpleNamespace(resource_id="job-1"))
    with pytest.raises(Refused) as refused:
        await cloud.start_job(JobSpec(gpu="h100", run="r", disk_gb=1))
    assert refused.value.code == "PlatformsUnknown" and jobs.calls == []


async def test_a_secret_is_stored_under_its_name_and_removed(cloud: NebiusCloud) -> None:
    async def wait(**options: object) -> None:
        assert options == WITHIN

    cloud._secrets = service = Service(SimpleNamespace(resource_id="s-1", wait=wait))
    assert await cloud.add_secret("rowzero-hf-1", "HF_TOKEN", SecretStr("hf_x")) == "s-1"
    [payload] = service.calls[0][0].spec.secret_version.payload
    assert (payload.key, payload.string_value) == ("HF_TOKEN", "hf_x")
    await cloud.remove_secret("s-1")
    assert service.calls[-1][0].id == "s-1"
    assert [options for _, options in service.calls] == [WITHIN, WITHIN]


class FakeS3:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    def put_object(self, Bucket: str, Key: str, Body: bytes) -> None:
        self.files[Key] = Body

    def get_object(self, Bucket: str, Key: str) -> dict:
        return {"Body": io.BytesIO(self.files[Key])}

    def delete_object(self, Bucket: str, Key: str) -> None:
        del self.files[Key]

    def get_paginator(self, _: str) -> SimpleNamespace:
        def paginate(Bucket: str, Prefix: str) -> list[dict]:
            return [{"Contents": [{"Key": key} for key in self.files if key.startswith(Prefix)]}]

        return SimpleNamespace(paginate=paginate)


async def test_no_answer_of_an_asked_question_reaches_the_bucket() -> None:
    s3 = FakeS3()
    bucket = Bucket(s3, "b")
    asked = [Pair("t1", "tune q", "tuneanswer"), Pair("e1", "exam q", "examanswer")]
    await bucket.put_run("r", {"rounds": 1}, [Pair("l1", "q", "a")], asked[:1], asked, b"print()")
    assert b"answer" not in s3.files["runs/r/in/questions.jsonl"]
    assert all(b"examanswer" not in body for body in s3.files.values())
    assert json.loads(s3.files["runs/r/in/tune.jsonl"])["answer"] == "tuneanswer"
    with pytest.raises(ValueError):
        await bucket.put_run("r2", {}, [Pair("e1", "exam q", "examanswer")], [], [Question("e1", "q")], b"")


async def test_only_new_finished_files_are_read_and_a_run_can_be_removed() -> None:
    s3 = FakeS3()
    bucket = Bucket(s3, "b")
    for name in (
        "progress/000010.json",
        "progress/000020.json",
        "used.json.tmp",
        "adapter/a.bin",
        "done.json",
    ):
        s3.files[f"runs/r/out/{name}"] = b"{}"
    s3.files["runs/rr/out/done.json"] = b"{}"
    new = await bucket.read_new("r", {"progress/000010.json"})
    assert sorted(new) == ["done.json", "progress/000020.json"]
    assert await bucket.read_json("r", "out/done.json") == {}
    await bucket.delete_run("r")
    assert list(s3.files) == ["runs/rr/out/done.json"]
