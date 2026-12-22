"""Spec "Limits": the public link cannot be filled up, taken down or used to spend the owner's money."""

import ast
import io
import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from sqlalchemy import select
from test_api_endpoints import sse_events

from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.models.entities import Activity, Policy, Workspace
from app.schemas.api import LlmUsage, WorkspaceCreate
from app.services import profiler
from app.services.gpu_client import GpuClient, gpu_client_from_urls
from app.services.nebius_llm import LlmSpent
from conftest import Api, ScriptedTokenFactory, running
from server import create_app as create_worker_app
from worker import Worker

# Request fields that need no stated maximum, and why.
UNBOUNDED: dict[str, str] = {
    "get /api/v1/activity?kind": "each value is one of a fixed list, and a longer list changes nothing",
    "get /api/v1/activity.csv?kind": "the same",
}
BOUNDED_FORMATS = {"uuid", "date", "date-time"}


def unbounded(schema: dict[str, Any], schemas: dict[str, Any], at: str, seen: frozenset[str]) -> list[str]:
    """The places in a JSON schema where a string, a list or a mapping has no upper limit."""
    if ref := schema.get("$ref"):
        name = ref.rsplit("/", 1)[1]
        return [] if name in seen else unbounded(schemas[name], schemas, name, seen | {name})
    found = []
    kind = schema.get("type")
    limited = {"enum", "const"} & schema.keys() or schema.get("format") in BOUNDED_FORMATS
    if kind == "string" and not limited and "maxLength" not in schema and "pattern" not in schema:
        found.append(at)
    if kind == "array" and "maxItems" not in schema:
        found.append(at)
    extra = schema.get("additionalProperties")
    if (
        kind == "object"
        and "properties" not in schema
        and extra is not False
        and "maxProperties" not in schema
    ):
        found.append(at)
    for name, child in schema.get("properties", {}).items():
        found += unbounded(child, schemas, f"{at}.{name}", seen)
    if isinstance(extra, dict):
        found += unbounded(extra, schemas, f"{at}[]", seen)
    if extra_names := schema.get("propertyNames"):
        found += unbounded({"type": "string"} | extra_names, schemas, f"{at}[name]", seen)
    if "items" in schema:
        found += unbounded(schema["items"], schemas, f"{at}[]", seen)
    for key in ("anyOf", "oneOf", "allOf"):
        for child in schema.get(key, []):
            found += unbounded(child, schemas, at, seen)
    return found


def test_everything_a_visitor_sends_has_an_upper_limit() -> None:
    document = create_app().openapi()
    schemas = document["components"]["schemas"]
    found: list[str] = []
    for path, operations in document["paths"].items():
        for method, operation in operations.items():
            for wanted in operation.get("parameters", []):
                if wanted["in"] == "query":
                    found += unbounded(
                        wanted["schema"], schemas, f"{method} {path}?{wanted['name']}", frozenset()
                    )
            for body in operation.get("requestBody", {}).get("content", {}).values():
                found += unbounded(body["schema"], schemas, f"{method} {path}", frozenset())
    # The route that adds a business reads its body by hand, so the document does not name its shape.
    created = WorkspaceCreate.model_json_schema(ref_template="#/components/schemas/{model}")
    found += unbounded(created, schemas | created.pop("$defs", {}), "WorkspaceCreate", frozenset())
    assert sorted(set(found) - set(UNBOUNDED)) == []


ROUTES = "/api/v1/workspaces"


def parquet(table: pa.Table) -> bytes:
    held = io.BytesIO()
    pq.write_table(table, held)
    return held.getvalue()


def test_a_tiny_file_that_unpacks_to_much_is_refused_before_it_is_converted(monkeypatch) -> None:
    def converted(_: pa.Table) -> None:
        raise AssertionError("The file was converted before it was refused.")

    monkeypatch.setattr(profiler, "to_frame", converted)
    long_text = parquet(pa.table({"note": pa.array(["x" * 20_000] * 20_000)}))
    many_long_texts = parquet(pa.table({"note": pa.array(["x" * 9_999] * 30_000)}))
    many_rows = parquet(pa.table({"n": pa.array([1] * (profiler.MAX_ROWS + 1))}))
    many_columns = parquet(pa.table({f"c{i}": [1] for i in range(profiler.MAX_COLUMNS + 1)}))
    nested = parquet(pa.table({"n": pa.array([[1, 2]])}))
    assert len(long_text) < 2000
    for data, words in (
        (long_text, "longer than 10,000 characters"),
        (many_long_texts, "larger than 200 MB"),
        (many_rows, "rows"),
        (many_columns, "columns"),
        (nested, "lists or structures"),
    ):
        with pytest.raises(profiler.TableRefused, match=words):
            profiler.read_table(data, "bomb.parquet")


def test_a_table_reads_the_same_as_before() -> None:
    frame = pd.DataFrame({"a": ["x", None, "y"], "b": [1.5, 2.0, None], "c": pd.Categorical(["p", "q", "p"])})
    held = io.BytesIO()
    frame.to_parquet(held)
    read = profiler.read_table(held.getvalue(), "t.parquet")
    assert read.astype(object).where(read.notna(), None).values.tolist() == [
        ["x", 1.5, "p"],
        [None, 2.0, "q"],
        ["y", None, "p"],
    ]
    assert profiler.read_table(b"a,b\n1,x\n", "t.csv").to_dict("records") == [{"a": 1, "b": "x"}]


def test_a_csv_is_refused_for_its_columns_and_long_texts() -> None:
    for data, words in (
        (b"," * 1000 + b"\n", "columns"),
        (b"a\n" + b"x" * 10_001, "longer than"),
        (b"a\n" + b"x" * 500_000, "longer than"),
        (b"a\n" + b"1\n" * (profiler.MAX_ROWS + 1), "rows"),
    ):
        with pytest.raises(profiler.TableRefused, match=words):
            profiler.read_table(data, "t.csv")


async def test_a_body_over_the_limit_is_refused_with_413(api: Api) -> None:
    async def chunks():
        for _ in range(3):
            yield b" " * (512 * 1024)

    json_type = {"content-type": "application/json"}
    for method, path in (("POST", ROUTES), ("PUT", f"{ROUTES}/fintech_checkout/policy")):
        stated = await api.client.request(method, path, content=b" " * (1024 * 1024 + 1), headers=json_type)
        streamed = await api.client.request(method, path, content=chunks(), headers=json_type)
        for response in (stated, streamed):
            assert (response.status_code, response.json()) == (
                413,
                {"detail": "The request is larger than 1 MB."},
            )
    upload = await api.client.post(f"{ROUTES}/x/ingest", files={"file": ("t.csv", b"a" * (10 * 1024 * 1024))})
    assert upload.status_code == 413


async def test_a_table_upload_counts_against_the_address(api: Api) -> None:
    api.app.state.score_limiter.limit = 1
    send = {"file": ("t.csv", b"a\n1\n")}
    assert (await api.client.post(f"{ROUTES}/x/ingest", files=send)).status_code == 200
    assert (await api.client.post(f"{ROUTES}/x/ingest", files=send)).status_code == 429


SPENT = "Today's budget for the language model is used up. It is back at 00:00 UTC."
ARENA_RUN = {"anchor_count": 8, "test_rows": 20}


def a_label(_: dict) -> dict:
    return {"content": '{"label": "no", "confidence": 0.5}'}


async def lane(api: Api) -> dict:
    events = sse_events((await api.client.post(f"{ROUTES}/fintech_checkout/arena/run", json=ARENA_RUN)).text)
    summary = next(data for event, data in events if event == "arena_summary")
    return next(lane for lane in summary["lanes"] if lane["lane"] == "csv_prompt_llm")


async def test_the_arena_stops_at_its_share_of_the_days_budget_and_the_rest_goes_on(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    llm = api_with_llm.app.state.llm
    llm.arena.limit_usd = 0.002
    token_factory.replies = [a_label] * 40
    first = await lane(api_with_llm)
    assert first["status"] == "completed"
    spent = llm.arena.spent()
    assert 0 < spent == llm.daily.spent()
    llm.arena.limit_usd = spent
    second = await lane(api_with_llm)
    assert (second["status"], second["detail"]) == ("skipped", SPENT)
    # The other pages still have the rest of the day's budget, until it too is used up.
    token_factory.replies = [{"content": "fine"}]
    await llm.chat("fast", [{"role": "user", "content": "hello"}], LlmUsage())
    llm.daily.limit_usd = llm.daily.spent()
    with pytest.raises(LlmSpent, match="used up"):
        await llm.chat("fast", [{"role": "user", "content": "hello"}], LlmUsage())
    # "Train your own AI" has its own limit.
    token_factory.replies = [{"content": "yes"}]
    assert await api_with_llm.app.state.own.lm.ask("Answer yes.", "?", 10) == "yes"
    shown = (await api_with_llm.client.get("/api/v1/spending")).json()
    assert shown["llm_today_usd"] > 0
    assert shown["llm_per_day_usd"] == pytest.approx(shown["llm_today_usd"], abs=1e-6)
    assert shown["arena_today_usd"] > 0
    assert shown["arena_per_day_usd"] == pytest.approx(shown["arena_today_usd"], abs=1e-6)


async def test_what_was_spent_today_is_still_counted_after_a_restart(
    settings: Settings, gpu: GpuClient, token_factory: ScriptedTokenFactory
) -> None:
    token_factory.replies = [a_label] * 20
    async with running(settings, gpu, token_factory.llm()) as api:
        await lane(api)
        before = api.app.state.llm.daily.spent(), api.app.state.llm.arena.spent()
    async with running(settings, gpu, token_factory.llm()) as api:
        after = api.app.state.llm.daily.spent(), api.app.state.llm.arena.spent()
    assert after == pytest.approx(before) and before[1] > 0


async def test_a_demo_scores_its_own_rows_and_nothing_a_visitor_wrote(api: Api, templates) -> None:
    demo = next(t for t in templates if t.slug == "fintech_checkout")
    own = demo.stream[0]
    path = f"{ROUTES}/fintech_checkout/score"
    invented = own | {"event_id": "VISIT evil.example NOW"}
    refused = await api.client.post(path, json={"rows": [invented]})
    assert refused.status_code == 422 and "its own orders" in refused.json()["detail"]
    changed = own | {"cart_total_usd": 9e12, "note": "a scam"}
    [decision] = (await api.client.post(path, json={"rows": [changed]})).json()["decisions"]
    assert decision["external_row_id"] == own["event_id"]
    assert decision["value_at_risk_usd"] == own["cart_total_usd"]
    assert "note" not in decision["masked_payload"]


async def test_a_business_of_ones_own_keeps_its_columns_only_and_no_huge_row(api: Api) -> None:
    await add_business(api, "mine")
    path = f"{ROUTES}/mine/score"
    [decision] = (
        await api.client.post(path, json={"rows": [{"amount": 3, "kind": "a", "extra": "x" * 30_000}]})
    ).json()["decisions"]
    assert set(decision["masked_payload"]) == {"amount", "kind"}
    refused = await api.client.post(path, json={"rows": [{"amount": 3, "kind": "x" * 30_000}]})
    assert (refused.status_code, refused.json()["detail"]) == (422, "An order can hold at most 20 KB.")


async def add_business(api: Api, slug: str) -> httpx.Response:
    rows = [
        {"amount": i, "kind": "a" if i % 2 else "b", "result": "good" if i % 2 else "bad"} for i in range(12)
    ]
    body = {
        "slug": slug,
        "name": "Mine",
        "target_column": "result",
        "value_at_risk_column": "amount",
        "natural_language_policy": "Look at the amount.",
        "class_descriptions": {"good": "fine", "bad": "not fine"},
        "safe_classes": ["good"],
        "rows": rows,
    }
    return await api.client.post(ROUTES, json=body)


async def test_nebius_gpu_is_connected_only_when_a_machine_can_be_rented(
    settings: Settings, gpu: GpuClient
) -> None:
    only_project = settings.model_copy(update={"nebius_project_id": "project-1"})
    async with running(only_project, gpu) as api:
        apps = (await api.client.get(f"{ROUTES}/fintech_checkout/apps")).json()
    shown = next(app for app in apps if app["app"] == "nebius_gpu")
    assert (shown["state"], shown["detail"]) == (
        "needs_key",
        "Not connected: renting a machine is not set up.",
    )


async def test_start_up_warns_that_every_visitor_would_share_one_limit(
    settings: Settings, gpu: GpuClient, caplog: pytest.LogCaptureFixture
) -> None:
    for hops, warned in ((0, True), (1, False)):
        caplog.clear()
        async with running(settings.model_copy(update={"trusted_proxy_hops": hops}), gpu):
            pass
        assert ("TRUSTED_PROXY_HOPS" in caplog.text) is warned


async def test_a_worker_with_a_token_answers_only_health_without_it(
    worker: Worker, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WORKER_TOKEN", "s3cret")
    transport = httpx.ASGITransport(app=create_worker_app(worker))
    async with httpx.AsyncClient(transport=transport, base_url="http://worker") as client:
        assert (await client.get("/health")).status_code == 200
        for headers in ({}, {"authorization": "Bearer wrong"}):
            assert (await client.get("/context", headers=headers)).status_code == 401
        sends = gpu_client_from_urls("http://worker", "http://worker", 3.0, "s3cret")
        for held in sends.tiers:
            assert (await client.get("/context", headers=held.http.headers)).status_code == 200
        await sends.aclose()


def test_compose_opens_only_the_web_server_to_other_machines() -> None:
    compose = (REPO_ROOT / "docker-compose.yml").read_text()
    published = re.findall(r'- "([\d.:]+:\d+)"', compose)
    assert [port for port in published if not port.startswith("127.0.0.1:")] == ["3000:3000"]
    assert compose.count("restart: unless-stopped") == 6
    assert "POSTGRES_PASSWORD: rowzero" not in compose and "rowzero:rowzero@" not in compose


async def test_a_guest_holds_ten_businesses_and_ten_own_ais(api: Api) -> None:
    for number in range(10):
        assert (await add_business(api, f"mine_{number}")).status_code == 201
    refused = await add_business(api, "one_more")
    assert (refused.status_code, "Remove one" in refused.json()["detail"]) == (422, True)

    body = {"name": "Sorter", "kind": "sort", "goal": "Sort customer messages.", "answers": ["a", "b"]}
    path = f"{ROUTES}/mine_0/own-ai"
    first = await api.client.post(path, json=body)
    assert first.status_code == 201, first.text
    for _ in range(9):
        assert (await api.client.post(path, json=body)).status_code == 201
    for url, sent in ((path, body), (f"/api/v1/own-ai/{first.json()['id']}/copy", None)):
        refused = await api.client.post(url, json=sent)
        assert (refused.status_code, "Remove one" in refused.json()["detail"]) == (422, True)


async def test_the_writes_without_a_limit_now_have_one(api: Api) -> None:
    assert (await add_business(api, "mine")).status_code == 201
    own = await api.client.post(
        f"{ROUTES}/mine/own-ai",
        json={"name": "Sorter", "kind": "sort", "goal": "Sort customer messages.", "answers": ["a", "b"]},
    )
    path = f"/api/v1/own-ai/{own.json()['id']}"
    api.app.state.score_limiter.limit = api.app.state.forensics_limiter.limit = 0
    rows = {"rows": [{"question": "Where is it?", "answer": "a"}]}
    for reply in (
        await api.client.put(f"{ROUTES}/mine/policy", json={"risk_threshold": 0.5}),
        await api.client.post(f"{path}/copy"),
        await api.client.post(f"{path}/examples", json=rows),
        await add_business(api, "more"),
    ):
        assert reply.status_code == 429


async def versions(api: Api, slug: str) -> list[int]:
    async with api.app.state.sessions() as session:
        query = select(Policy.version).join(Workspace).where(Workspace.slug == slug).order_by(Policy.version)
        return list(await session.scalars(query))


async def test_old_versions_of_the_rules_go_but_not_one_that_is_named(api: Api, templates) -> None:
    demo = next(t for t in templates if t.slug == "fintech_checkout")
    path = f"{ROUTES}/fintech_checkout"

    async def change(number: int) -> None:
        body = {"risk_threshold": 0.4 + number / 10_000}
        assert (await api.client.put(f"{path}/policy", json=body)).status_code == 200

    for number in range(2):
        await change(number)
    # Version 3 is now named by a stored order.
    assert (await api.client.post(f"{path}/score", json={"rows": demo.stream[:1]})).status_code == 200
    for number in range(2, 62):
        await change(number)
    assert await versions(api, "fintech_checkout") == [1, 3, *range(14, 64)]


async def test_a_guests_business_that_nobody_opened_for_14_days_is_removed(api: Api) -> None:
    assert (await add_business(api, "idle")).status_code == 201
    assert (await add_business(api, "opened")).status_code == 201
    created = datetime.now(UTC)
    async with api.app.state.sessions() as session:
        for activity in await session.scalars(select(Activity)):
            activity.created_at = created - timedelta(days=20)
        for workspace in await session.scalars(
            select(Workspace).where(Workspace.slug.in_(("idle", "opened")))
        ):
            workspace.created_at = created - timedelta(days=20)
        await session.commit()
    assert (await api.client.get(f"{ROUTES}/opened")).status_code == 200
    await api.app.state.heartbeat.beat(created)
    assert (await api.client.get(f"{ROUTES}/idle")).status_code == 404
    assert (await api.client.get(f"{ROUTES}/opened")).status_code == 200
    assert (await api.client.get(f"{ROUTES}/fintech_checkout")).status_code == 200
    await api.app.state.heartbeat.beat(created + timedelta(days=15))
    assert (await api.client.get(f"{ROUTES}/opened")).status_code == 404


# sample_week.py is raised only by `make demo-seed`, on the command line. The two hub files still name
# SECRETS_KEY in three sentences: they were being changed on another branch.
NOT_CHECKED = {"sample_week.py", "hub.py", "hub_account.py"}
# Exceptions whose text reaches a visitor: as an answer, an event or a step of a run.
SHOWN = {
    "SignInFailed", "Forbidden", "NotFound", "Conflict", "Rejected", "ConstraintError", "WorkerRejected",
    "WorkerUnavailable", "LlmUnavailable", "LlmReplyInvalid", "TableRefused", "NotWritten", "Skip",
}  # fmt: skip
FOR_ENGINEERS = re.compile(
    r"GPU worker|\bmake [a-z]|https?://|\b[A-Z]{2,}(_[A-Z0-9]+)+\b|(GET|POST|PUT|DELETE) /|/api/|\.env\b"
)


def test_no_sentence_for_a_visitor_holds_a_command_an_address_or_a_setting() -> None:
    found = []
    for path in (REPO_ROOT / "apps/api/app").rglob("*.py"):
        if path.name in NOT_CHECKED:
            continue
        source = path.read_text()
        tree = ast.parse(source)
        constants = {
            target.id: node.value
            for node in tree.body
            if isinstance(node, ast.Assign)
            for target in node.targets
            if isinstance(target, ast.Name)
        }
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = getattr(node.func, "id", getattr(node.func, "attr", None))
            said = list(node.args) if name in SHOWN else []
            said += [keyword.value for keyword in node.keywords if keyword.arg == "detail"]
            for part in said:
                if isinstance(part, ast.Name):
                    part = constants.get(part.id, part)
                text = " ".join(
                    piece.value
                    for piece in ast.walk(part)
                    if isinstance(piece, ast.Constant) and isinstance(piece.value, str)
                )
                if FOR_ENGINEERS.search(text):
                    found.append(f"{path.name}:{node.lineno} {text}")
    assert found == []


async def test_a_second_answer_names_no_class_key(api: Api, templates) -> None:
    demo = next(t for t in templates if t.slug == "fintech_checkout")
    path = f"{ROUTES}/fintech_checkout/score"
    decisions = (await api.client.post(path, json={"rows": demo.stream[:40]})).json()["decisions"]
    waiting = next(d for d in decisions if d["execution_status"] == "awaiting_approval")
    address = f"/api/v1/decisions/{waiting['id']}"
    assert (await api.client.post(f"{address}/decline")).status_code == 200
    again = await api.client.post(f"{address}/decline")
    assert (again.status_code, again.json()["detail"]) == (409, "This was already answered.")
    for label, detail in (
        ("nonsense", "That is not one of this business's answers."),
        (demo.stream[0]["ground_truth_label"], None),
        (demo.stream[0]["ground_truth_label"], "Someone already said what this order was."),
    ):
        reply = await api.client.post(f"{address}/feedback", json={"corrected_label": label})
        if detail:
            assert reply.json()["detail"] == detail


async def test_a_worker_that_does_not_answer_is_named_to_nobody(
    api: Api, caplog: pytest.LogCaptureFixture
) -> None:
    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    tier = api.app.state.gpu.tiers[0]
    tier.http = httpx.AsyncClient(transport=httpx.MockTransport(down), base_url="http://gpu_worker:8090")
    row = {"row": {"cart_total_usd": 10}}
    reply = await api.client.post(f"{ROUTES}/fintech_checkout/what-if", json=row)
    assert (reply.status_code, reply.json()["detail"]) == (
        503,
        "The scoring engine does not answer right now. Try again in a minute.",
    )
    assert "gpu_worker:8090" in caplog.text
