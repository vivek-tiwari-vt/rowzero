"""Small server rules: an order found by its number, addresses that name nothing, words for a busy
Hugging Face, costs and rights decided on the server, and what "Behind the scenes" counts."""

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from test_access import browser, member, sign_up
from test_composio import FakeComposio, connected
from test_own_costs import choose, cost, model, work
from test_own_hub import answer, client

from app.config import Settings
from app.models.entities import Span
from app.schemas.seed import SeedTemplate
from app.services import observability
from app.services.access import SYSTEM
from app.services.connectors import TOOLS
from app.services.gpu_client import GpuClient
from app.services.tracing import recorder
from app.services.workflows.health_round import check_parts
from app.services.workspaces import Rejected, get_workspace
from conftest import Api, running

V1 = "/api/v1"
SHOP = "supply_chain_tariff"


async def scored(api: Api, templates: list[SeedTemplate], rows: int) -> list[dict]:
    stream = next(t for t in templates if t.slug == SHOP).stream[:rows]
    made = await api.client.post(f"{V1}/workspaces/{SHOP}/score", json={"rows": stream})
    return made.json()["decisions"]


async def test_an_order_is_found_by_the_number_people_see(api: Api, templates: list[SeedTemplate]) -> None:
    await scored(api, templates, 12)

    async def found(q: str) -> set[str]:
        page = await api.client.get(f"{V1}/activity", params={"q": q, "limit": 100})
        assert page.status_code == 200, page.text
        return {line["external_row_id"] for line in page.json()["items"]}

    assert await found("1") == {"SHP-S001"}
    assert await found("11") >= {"SHP-S011"}
    assert await found("s012") == {"SHP-S012"}
    assert await found("zz") == set()


@pytest.mark.parametrize(
    "path",
    ["/workspaces/%00", "/workspaces/a%00b/apps", "/own-ai/%00/card", "/runs/%00", "/decisions/%00/run"],
)
async def test_an_address_with_a_nul_names_nothing(api: Api, path: str) -> None:
    assert (await api.client.get(V1 + path)).status_code == 404


async def test_a_report_that_costs_money_needs_the_right_to_approve(
    api: Api, templates: list[SeedTemplate]
) -> None:
    [decision] = await scored(api, templates, 1)
    admin = browser(api)
    await sign_up(admin, "owner@example.com")
    viewer = await member(api, admin, "viewer")
    path = f"{V1}/decisions/{decision['id']}/forensics"
    assert (await viewer.post(path)).status_code == 403
    # A guest may: the answer is only that no key is set.
    assert (await browser(api).post(path)).status_code == 503


@pytest.mark.parametrize(
    ("status", "words"),
    [(503, "still preparing this dataset. Try again in a minute."), (429, "Try again in five minutes.")],
)
async def test_a_busy_dataset_server_says_so_in_words(status: int, words: str) -> None:
    with pytest.raises(Rejected, match=words):
        await client(answer({}, status)).dataset_rows("owner/name", "q", "a", [], 10)


def test_written_examples_are_paid_for_the_free_way_too() -> None:
    free = cost(model(4_020_000_000), work(), choose("simple"))
    written = cost(model(4_020_000_000), work(), choose("simple", written_examples=20))
    assert (free.limit_usd, free.lines) == (0, [])
    assert [line.part for line in written.lines] == ["write_examples"] and written.limit_usd > 0


async def test_only_who_manages_a_team_is_offered_to_connect_hugging_face(
    settings: Settings, gpu: GpuClient
) -> None:
    settings.secrets_key = SecretStr(Fernet.generate_key().decode())
    async with running(settings, gpu) as api:
        admin = browser(api)
        await sign_up(admin, "owner@example.com")
        viewer = await member(api, admin, "viewer")

        async def offered(who: httpx.AsyncClient) -> bool:
            return (await who.get(f"{V1}/team/hugging-face")).json()["can_connect"]

        assert [await offered(who) for who in (admin, viewer, browser(api))] == [True, False, False]


async def test_the_health_round_names_what_is_set_up(settings: Settings, gpu: GpuClient) -> None:
    async def names(api: Api) -> list[str]:
        context = SimpleNamespace(
            engine=api.app.state.workflows,
            workspace=lambda session: get_workspace(session, SHOP, SYSTEM),
        )
        return (await check_parts(context))["set_up"]

    async with running(settings, gpu) as api:
        assert await names(api) == []
    settings.tavily_api_key = SecretStr("key")
    async with running(settings, gpu) as api:
        assert await names(api) == ["web_research"]
    async with connected(settings, gpu, FakeComposio()) as api:
        assert set(TOOLS) & set(await names(api))


async def test_listed_runs_carry_their_route_and_business(api: Api, templates: list[SeedTemplate]) -> None:
    await scored(api, templates, 1)
    await recorder.flush()
    listed = (await api.client.get(f"{V1}/observability")).json()["slowest"]
    assert {r["workspace"] for r in listed if r["name"] == "check_order"} == {
        "Global Supply Chain & Cold-Chain Tariff Rescue"
    }
    assert ("POST", "/workspaces/{slug}/score") in {(r["method"], r["route"]) for r in listed}


def test_behind_the_scenes_counts_order_steps_names_failures_and_trims_the_histogram() -> None:
    now = datetime.now(UTC)

    def run(trace: str, name: str, ms: float, child_error: str | None = None, **attributes) -> list[Span]:
        common = {"trace_id": trace, "started_at": now - timedelta(minutes=5), "workspace_id": None}
        root = Span(id=uuid.uuid4(), name=name, part="api", duration_ms=ms, attributes=attributes, **common)
        child = Span(
            id=uuid.uuid4(),
            parent_id=root.id,
            name="model_compute",
            part="model",
            duration_ms=ms / 2,
            error=child_error,
            attributes={},
            **common,
        )
        return [root, child]

    spans = run("a", "check_order", 7) + run("b", "workflow", 900, "No GPU worker answered.", workflow="x")
    got = observability.figures(spans, 24, now, ({}, {}), observability.shown_of(spans))
    assert [(step.name, step.runs) for step in got.steps] == [("check_order", 1), ("model_compute", 1)]
    [failure] = got.failed
    assert (failure.trace_id, failure.failed_step, failure.error, failure.workflow) == (
        "b",
        "model_compute",
        "No GPU worker answered.",
        "x",
    )
    assert [(b.from_ms, b.to_ms, b.orders) for b in got.speed_bins] == [(0, 5, 0), (5, 10, 1), (10, 20, 0)]
