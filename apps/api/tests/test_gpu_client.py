import httpx
import pytest

import contracts
from app.schemas import gpu as api_contracts
from app.schemas.seed import SeedTemplate
from app.services.gpu_client import (
    COOLDOWN_S,
    GpuClient,
    Tier,
    WorkerRejected,
    WorkerUnavailable,
    bundle_hash,
)
from tests.conftest import tier
from worker import Worker

SHARED = (
    "AnchorRowSpec",
    "GPUContextBundle",
    "GPUBatchScoreRequest",
    "GPURowScore",
    "GPUBatchScoreResponse",
    "ContextSyncResponse",
)


def bundle_of(template: SeedTemplate, workspace_id: str | None = None) -> api_contracts.GPUContextBundle:
    kinds = {
        name: "numeric" if isinstance(value, int | float) and not isinstance(value, bool) else "categorical"
        for name, value in template.anchors[0].items()
        if name
        not in {template.id_column, template.target_column, template.regression_column, *template.pii_columns}
    }
    return api_contracts.GPUContextBundle(
        workspace_id=workspace_id or template.slug,
        policy_version=1,
        task_type="hybrid" if template.regression_column else "classification",
        target_column=template.target_column,
        regression_column=template.regression_column,
        natural_language_policy=template.natural_language_policy,
        column_descriptions={name: template.column_descriptions.get(name, "") for name in kinds},
        class_descriptions=template.class_descriptions,
        safe_classes=template.safe_classes,
        column_kinds=kinds,
        anchors=[
            api_contracts.AnchorRowSpec(row_data=row, label=row[template.target_column])
            for row in template.anchors
        ],
    )


@pytest.mark.parametrize("name", SHARED)
def test_the_api_copy_of_a_worker_contract_has_the_same_fields(name: str) -> None:
    ours = getattr(api_contracts, name).model_json_schema()
    theirs = getattr(contracts, name).model_json_schema()
    assert ours["properties"] == theirs["properties"]
    assert ours.get("required") == theirs.get("required")
    assert (api_contracts.MAX_ROWS, api_contracts.MAX_CLASSES) == (contracts.MAX_ROWS, contracts.MAX_CLASSES)


async def test_first_score_sends_the_bundle_and_later_scores_do_not(
    gpu: GpuClient, worker: Worker, templates: list[SeedTemplate]
) -> None:
    bundle = bundle_of(templates[0])
    rows = templates[0].validation[:4]
    first, name = await gpu.score(bundle, rows)
    assert name == "primary"
    assert len(first.scores) == 4
    assert first.engine_used == "cpu-dev-fallback"
    assert first.gpu_device_name == "cpu"
    assert first.gpu_inference_ms > 0
    synced_at = worker.last_checkpoint_at
    again, _ = await gpu.score(bundle, rows)
    assert again.scores == first.scores
    assert worker.last_checkpoint_at == synced_at


async def test_a_worker_that_lost_its_state_is_sent_the_bundle_again(
    gpu: GpuClient, worker: Worker, templates: list[SeedTemplate]
) -> None:
    bundle = bundle_of(templates[0])
    rows = templates[0].validation[:2]
    before, _ = await gpu.score(bundle, rows)
    worker.contexts.clear()
    after, _ = await gpu.score(bundle, rows)
    assert after.scores == before.scores


async def test_a_worker_holding_another_bundle_is_corrected(
    gpu: GpuClient, worker: Worker, templates: list[SeedTemplate]
) -> None:
    """Postgres is the source of truth: a bundle some other caller synced does not survive the next score."""
    template = templates[0]
    bundle = bundle_of(template)
    rows = template.validation[:2]
    expected, _ = await gpu.score(bundle, rows)
    fewer = bundle.model_copy(update={"anchors": bundle.anchors[:8]})
    worker.sync(contracts.GPUContextBundle.model_validate(fewer.model_dump()))
    corrected, _ = await gpu.score(bundle, rows)
    assert corrected.scores == expected.scores
    assert corrected.context_key == expected.context_key


async def test_a_changed_bundle_is_synced_before_scoring(
    gpu: GpuClient, templates: list[SeedTemplate]
) -> None:
    template = templates[0]
    bundle = bundle_of(template)
    first, _ = await gpu.score(bundle, template.validation[:2])
    fewer = bundle.model_copy(update={"anchors": bundle.anchors[:8]})
    second, _ = await gpu.score(fewer, template.validation[:2])
    assert second.context_key != first.context_key


async def test_more_than_128_rows_is_refused_before_any_call(
    gpu: GpuClient, templates: list[SeedTemplate]
) -> None:
    with pytest.raises(ValueError, match="at most 128"):
        await gpu.score(bundle_of(templates[0]), templates[0].stream[:129])


def silent_tier(name: str, delay_log: list[float]) -> Tier:
    """A worker that never answers within the timeout it is given."""

    def never(request: httpx.Request) -> httpx.Response:
        delay_log.append(request.extensions["timeout"]["read"])
        raise httpx.ReadTimeout("no answer", request=request)

    return Tier(name, httpx.AsyncClient(transport=httpx.MockTransport(never), base_url=f"http://{name}"))


async def test_fallback_answers_when_the_primary_does_not(
    worker: Worker, templates: list[SeedTemplate]
) -> None:
    waited: list[float] = []
    now = [1000.0]
    client = GpuClient(
        [silent_tier("primary", waited), tier("fallback", worker)], score_timeout_s=3.0, clock=lambda: now[0]
    )
    bundle = bundle_of(templates[1])
    response, name = await client.score(bundle, templates[1].validation[:3])
    assert name == "fallback"
    assert len(response.scores) == 3
    assert response.scores[0].quantiles is not None

    calls = len(waited)
    _, name = await client.score(bundle, templates[1].validation[:3])
    assert name == "fallback"
    assert len(waited) == calls, "a tier that just failed is skipped while it cools down"

    now[0] += COOLDOWN_S + 1
    await client.score(bundle, templates[1].validation[:3])
    assert len(waited) == calls + 1, "after the cool-down the primary is tried again"
    health = await client.health()
    assert (health["connected"], health["tier"]) == (True, "fallback")


async def test_the_score_timeout_is_the_configured_three_seconds(templates: list[SeedTemplate]) -> None:
    waited: list[float] = []
    client = GpuClient([silent_tier("primary", waited)], score_timeout_s=3.0)
    bundle = bundle_of(templates[0])
    client.tiers[0].synced[bundle.workspace_id] = (bundle_hash(bundle), "already-synced")
    with pytest.raises(WorkerUnavailable, match="The scoring engine does not answer right now"):
        await client.score(bundle, templates[0].validation[:1])
    assert waited == [3.0]
    assert (await client.health()) == {"connected": False, "tier": None}


async def test_a_refused_request_is_not_retried_on_the_fallback(
    worker: Worker, templates: list[SeedTemplate]
) -> None:
    other = Worker(worker.engine, worker.store)
    client = GpuClient([tier("primary", worker), tier("fallback", other)], score_timeout_s=3.0)
    bundle = bundle_of(templates[0])
    bad = bundle.model_copy(update={"safe_classes": ["not_a_class"]})
    with pytest.raises(WorkerRejected, match="could not use this request"):
        await client.sync(bad)
    assert other.contexts == {}


@pytest.mark.parametrize("code", ["tlp_class_limit", "unknown"])
async def test_only_a_known_class_limit_gets_a_specific_safe_error(
    worker: Worker, templates: list[SeedTemplate], code: str
) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        return httpx.Response(422, headers={"X-RowZero-Error": code}, json={"detail": "private example"})

    first = Tier("primary", httpx.AsyncClient(transport=httpx.MockTransport(refuse), base_url="http://w"))
    client = GpuClient([first, tier("fallback", worker)], score_timeout_s=3.0)
    with pytest.raises(WorkerRejected) as caught:
        await client.sync(bundle_of(templates[0]))
    assert ("up to 8 classes" in str(caught.value)) == (code == "tlp_class_limit")
    assert "private example" not in str(caught.value) + caught.value.for_record
    assert worker.contexts == {} and first.down_until == 0


async def test_the_engine_is_the_one_that_answered_the_orders(gpu: GpuClient, worker: Worker) -> None:
    """A probe asks the first worker even while the second one answers, so it only fills an empty name."""
    await gpu.probe(2.0)
    assert gpu.engine == "cpu-dev-fallback"
    gpu.engine = "kumo-tabular-small-cpu"
    await gpu.probe(2.0)
    assert gpu.engine == "kumo-tabular-small-cpu"


def test_the_names_of_nvidias_engines_match_the_workers() -> None:
    assert api_contracts.NVIDIA_ENGINES == {contracts.ENGINE_CUDA, contracts.ENGINE_CPU}


async def test_a_first_worker_that_only_answers_probes_does_not_name_the_engine(
    worker: Worker, templates: list[SeedTemplate]
) -> None:
    """It says NVIDIA on /health but fails to score, so the second worker's stand-in is what answers."""

    def half_broken(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/health":
            return httpx.Response(200, json={"engine_used": "kumo-tabular-small-cpu"})
        return httpx.Response(500)

    first = Tier(
        "primary", httpx.AsyncClient(transport=httpx.MockTransport(half_broken), base_url="http://primary")
    )
    gpu = GpuClient([first, tier("fallback", worker)], score_timeout_s=3.0)
    await gpu.score(bundle_of(templates[0]), templates[0].validation[:2])
    await gpu.probe(2.0)
    assert gpu.engine == "cpu-dev-fallback"


async def test_an_nvidia_name_in_a_score_answer_is_kept(
    worker: Worker, templates: list[SeedTemplate]
) -> None:
    """The real worker's answers, renamed on the way back as a worker with the NVIDIA model would name them."""
    inner = tier("inner", worker).http

    async def renamed(request: httpx.Request) -> httpx.Response:
        response = await inner.request(
            request.method, request.url.raw_path.decode(), content=request.content, headers=request.headers
        )
        body = response.content.replace(b"cpu-dev-fallback", b"kumo-tabular-small-cpu")
        return httpx.Response(response.status_code, content=body)

    gpu = GpuClient(
        [Tier("primary", httpx.AsyncClient(transport=httpx.MockTransport(renamed), base_url="http://w"))],
        score_timeout_s=3.0,
    )
    await gpu.score(bundle_of(templates[0]), templates[0].validation[:2])
    assert gpu.engine == "kumo-tabular-small-cpu"


async def test_every_call_says_how_long_its_answer_is_waited_for(templates: list[SeedTemplate]) -> None:
    waits: dict[str, str | None] = {}

    def answer(request: httpx.Request) -> httpx.Response:
        waits[request.url.path] = request.headers.get("x-wait-s")
        if request.url.path == "/context/sync":
            synced = api_contracts.ContextSyncResponse(
                workspace_id="w", policy_version=1, anchor_count=1, context_key="k", persisted=True,
                engine_used="cpu-dev-fallback", policy_predicates=[], policy_clauses_not_applied=[],
                unobserved_classes=[], fit_ms=1, checkpoint_ms=1,
            )  # fmt: skip
            return httpx.Response(200, content=synced.model_dump_json())
        return httpx.Response(500)

    client = GpuClient(
        [Tier("primary", httpx.AsyncClient(transport=httpx.MockTransport(answer), base_url="http://w"))], 7.0
    )
    run = api_contracts.FitPredictRequest(
        task="classification", column_kinds={"x": "numeric"}, rows=[{"x": 1}, {"x": 2}],
        answers=["a", "b"], ask=[{"x": 1}], natural_language_policy="",
    )  # fmt: skip
    for call in (
        client.score(bundle_of(templates[0]), templates[0].validation[:1]),
        client.fit_predict(run),
        client.simulate_preemption(),
    ):
        with pytest.raises(WorkerUnavailable):
            await call
    await client.health()
    await client.drop("w")

    assert waits == {
        "/context/sync": "60.0",
        "/score": "7.0",
        "/fit-predict": "60.0",
        "/preemption/simulate": "60.0",
        "/health": "1.0",
        "/context/w": "1.0",
    }
    await client.aclose()
