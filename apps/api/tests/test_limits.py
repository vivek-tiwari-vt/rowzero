"""Spec "Limits": the public link cannot be filled up, taken down or used to spend the owner's money."""

import ast
import asyncio
import io
import json
import re
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from sqlalchemy import delete, select
from test_api_endpoints import sse_events

from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.models.entities import Activity, GuestVisit, OwnAi, OwnModel, Policy, Workspace
from app.schemas.api import LlmUsage, WorkspaceCreate
from app.schemas.profile import MAX_COLUMNS
from app.services import profiler, workspace_builder
from app.services.gpu_client import GpuClient, gpu_client_from_urls
from app.services.nebius_llm import LlmSpent, LlmUnavailable, NebiusLLM
from app.services.own_ai.prices import PRICES
from conftest import LISTED_MODELS, TOKEN_FACTORY, Api, ScriptedTokenFactory, running
from server import create_app as create_worker_app
from worker import Worker

# Request fields that need no stated maximum, and why. Path parameters are one exception too: they only name
# a thing to look up, and an unknown name is a 404 whatever its length.
UNBOUNDED: dict[str, str] = {
    "get /api/v1/activity?kind": "each value is one of a fixed list, and a longer list changes nothing",
    "get /api/v1/activity.csv?kind": "the same",
    **dict.fromkeys(
        ("Gather.dataset", "TrainChoices.base", "TrainStart.base"),
        "the pattern HUB_NAME allows 193 characters",
    ),
    "WorkspaceCreate.slug": "the pattern allows 40 characters",
    **dict.fromkeys(
        (
            "get /api/v1/activity?workspace",
            "get /api/v1/activity.csv?workspace",
            "get /api/v1/observability?workspace",
        ),
        "only looks a business up; routes/record.py is another branch's and gets its maximum there",
    ),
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
    if kind == "string" and not limited and "maxLength" not in schema:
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


def parquet(table: pa.Table, **how: Any) -> bytes:
    held = io.BytesIO()
    pq.write_table(table, held, **how)
    return held.getvalue()


def test_a_tiny_file_that_unpacks_to_much_is_refused_before_it_is_converted(monkeypatch) -> None:
    def converted(_: pa.Table) -> None:
        raise AssertionError("The file was converted before it was refused.")

    monkeypatch.setattr(profiler, "to_frame", converted)
    long_text = parquet(pa.table({"note": pa.array(["x" * 20_000] * 20_000)}))
    many_long_texts = parquet(pa.table({"note": pa.array(["x" * 9_999] * 30_000)}))
    many_rows = parquet(pa.table({"n": pa.array([1] * (profiler.MAX_ROWS + 1))}))
    many_columns = parquet(pa.table({f"c{i}": [1] for i in range(MAX_COLUMNS + 1)}))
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


def test_a_parquet_file_is_checked_in_little_memory_and_never_costs_more(monkeypatch) -> None:
    """The sizes a file states about itself are the sender's word, so the check is held to a memory limit."""
    monkeypatch.setattr(profiler, "CHECK_MEMORY_BYTES", 150 * 1024 * 1024)
    # 10,000 different texts: a check that kept its batches would hold the dictionary 300 times, 300 MB.
    many_values = parquet(pa.table({"note": [f"{i % 10_000:0100}" for i in range(30_000)]}))
    assert len(profiler.read_table(many_values, "t.parquet")) == 30_000
    one_huge_text = parquet(
        pa.table({"note": ["x" * 100_000_000]}), compression="zstd", write_statistics=False
    )
    assert len(one_huge_text) < 100_000
    monkeypatch.setattr(profiler, "CHECK_MEMORY_BYTES", 30 * 1024 * 1024)
    with pytest.raises(profiler.TableRefused, match="larger than 200 MB"):
        profiler.read_table(one_huge_text, "t.parquet")


def test_a_check_that_dies_or_hangs_refuses_the_file(monkeypatch) -> None:
    data = parquet(pa.table({"n": [1]}))
    monkeypatch.setattr(profiler, "CHECK_TIMEOUT_S", 0.001)
    with pytest.raises(profiler.TableRefused, match="too long"):
        profiler.read_table(data, "t.parquet")
    monkeypatch.undo()
    with pytest.raises(profiler.TableRefused, match="could not be read"):
        profiler.read_table(b"PAR1 nothing", "t.parquet")


async def test_two_columns_of_one_name_are_refused(api: Api) -> None:
    held = parquet(pa.Table.from_arrays([pa.array([1]), pa.array([2])], names=["a", "a"]))
    reply = await api.client.post(f"{ROUTES}/x/ingest", files={"file": ("t.parquet", held)})
    assert (reply.status_code, reply.json()["detail"]) == (
        422,
        "Two columns of the table have the same name.",
    )


def test_a_long_text_is_searched_for_personal_details_once_not_once_a_character() -> None:
    started = time.perf_counter()
    for text in ("x" * 200_000, "a." * 100_000, "x@" * 100_000):
        profiler.scrub_text(text, b"key")
    assert time.perf_counter() - started < 5  # the square of the length took minutes
    assert "@" not in profiler.scrub_text("x" * 100 + " me@example.com", b"key")


async def test_no_text_of_a_sent_row_is_longer_than_a_cell(api: Api) -> None:
    for note in ("x" * 10_001, ["x"], {"a": "b"}):
        reply = await api.client.post(
            f"{ROUTES}/fintech_checkout/what-if", json={"row": {"cart_total_usd": 1, "note": note}}
        )
        assert reply.status_code == 422, note


async def test_rows_sent_as_json_are_refused_for_their_columns_before_a_table_is_built(api: Api) -> None:
    rows = [{f"c{i}_{n}": 1 for i in range(150)} for n in range(3)]
    body = business_body("wide") | {"rows": rows}
    reply = await api.client.post(ROUTES, json=body)
    assert (reply.status_code, reply.json()["detail"]) == (422, "The table has more than 200 columns.")


async def test_a_business_keeps_no_huge_row_and_not_too_much_in_all(api: Api) -> None:
    body = business_body("big")
    huge = [row | {"a": "x" * 9_000, "b": "x" * 9_000, "c": "x" * 9_000} for row in body["rows"]]
    reply = await api.client.post(ROUTES, json=body | {"rows": huge})
    assert (reply.status_code, reply.json()["detail"]) == (422, "An order can hold at most 20 KB.")
    many = [body["rows"][i % 12] | {"note": "word " * 600} for i in range(2_000)]
    held = io.BytesIO()
    pd.DataFrame(many).to_parquet(held)
    config = {name: value for name, value in body.items() if name != "rows"}
    reply = await api.client.post(
        ROUTES, data={"config": json.dumps(config)}, files={"file": ("t.parquet", held.getvalue())}
    )
    assert reply.status_code == 422 and "more than 5 MB" in reply.json()["detail"], reply.text


async def test_one_address_adds_only_so_many_businesses_a_day(api: Api) -> None:
    api.app.state.new_business_limiter.limit = 1
    assert (await add_business(api, "first")).status_code == 201
    api.client.cookies.clear()  # a new guest is free to make
    assert (await add_business(api, "second")).status_code == 429


async def test_businesses_added_at_the_same_time_are_counted(api: Api, monkeypatch) -> None:
    monkeypatch.setattr(workspace_builder, "MAX_BUSINESSES", 2)
    monkeypatch.setattr(profiler, "TABLES_WAITING", 20)
    assert (await add_business(api, "first")).status_code == 201
    replies = await asyncio.gather(*(add_business(api, f"more_{n}") for n in range(8)))
    assert sorted(reply.status_code for reply in replies) == [201] + [422] * 7


async def test_own_ais_added_at_the_same_time_are_counted(api: Api) -> None:
    assert (await add_business(api, "mine")).status_code == 201
    path = f"{ROUTES}/mine/own-ai"
    replies = await asyncio.gather(*(api.client.post(path, json=SORTER) for _ in range(20)))
    assert sorted(reply.status_code for reply in replies) == [201] * 10 + [422] * 10


async def test_the_table_work_of_a_new_business_holds_no_database_connection(api: Api, monkeypatch) -> None:
    held: list[int] = []
    engine = api.app.state.sessions.kw["bind"]
    profile = workspace_builder.profile_frame

    def looked(*args):
        held.append(engine.pool.checkedout())
        return profile(*args)

    # The ready-made AIs are fetched in the background when the server starts, with connections of their own.
    await asyncio.gather(*api.app.state.own.tasks)
    monkeypatch.setattr(workspace_builder, "profile_frame", looked)
    assert (await add_business(api, "mine")).status_code == 201
    assert held == [0]


async def test_table_work_runs_two_at_a_time_off_the_loop_and_few_wait() -> None:
    running_now, most, threads, gate = 0, 0, set(), threading.Event()
    lock = threading.Lock()

    def work() -> None:
        nonlocal running_now, most
        with lock:
            running_now += 1
            most = max(most, running_now)
            threads.add(threading.current_thread())
        gate.wait(5)
        with lock:
            running_now -= 1

    asked = [asyncio.create_task(profiler.off_loop(work)) for _ in range(6)]
    await asyncio.sleep(0.05)
    with pytest.raises(profiler.TablesBusy):
        await profiler.off_loop(work)
    gate.set()
    await asyncio.gather(*asked)
    assert most == 2 and threading.main_thread() not in threads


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
    # The limit is of bytes: 3,500 characters of Chinese are 10.5 KB.
    row = {"amount": 3, "kind": "\u6f22" * 3_500, "extra": "x" * 9_000}
    [decision] = (await api.client.post(path, json={"rows": [row]})).json()["decisions"]
    assert set(decision["masked_payload"]) == {"amount", "kind"}
    refused = await api.client.post(path, json={"rows": [{"amount": 3, "kind": "\u6f22" * 7_000}]})
    assert (refused.status_code, refused.json()["detail"]) == (422, "An order can hold at most 20 KB.")


def business_body(slug: str) -> dict:
    rows = [
        {"amount": i, "kind": "a" if i % 2 else "b", "result": "good" if i % 2 else "bad"} for i in range(12)
    ]
    return {
        "slug": slug,
        "name": "Mine",
        "target_column": "result",
        "value_at_risk_column": "amount",
        "natural_language_policy": "Look at the amount.",
        "class_descriptions": {"good": "fine", "bad": "not fine"},
        "safe_classes": ["good"],
        "rows": rows,
    }


async def add_business(api: Api, slug: str) -> httpx.Response:
    return await api.client.post(ROUTES, json=business_body(slug))


SORTER = {"name": "Sorter", "kind": "sort", "goal": "Sort customer messages.", "answers": ["a", "b"]}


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

    body = SORTER
    path = f"{ROUTES}/mine_0/own-ai"
    first = await api.client.post(path, json=body)
    assert first.status_code == 201, first.text
    for _ in range(9):
        assert (await api.client.post(path, json=body)).status_code == 201
    for url, sent in ((path, body), (f"/api/v1/own-ai/{first.json()['id']}/copy", None)):
        refused = await api.client.post(url, json=sent)
        assert (refused.status_code, "Remove one" in refused.json()["detail"]) == (422, True)


async def test_fixes_answers_and_rules_have_their_stated_sizes(api: Api) -> None:
    path = f"{ROUTES}/fintech_checkout"
    lever = (await api.client.get(path)).json()["controllable_levers"][0]

    async def changed(levers: list[dict]) -> int:
        return (await api.client.put(f"{path}/policy", json={"controllable_levers": levers})).status_code

    for size, status in ((8, 200), (9, 422)):
        answers = (lever["options"] * size)[:size]
        assert await changed([lever | {"options": answers}]) == status, size
        assert await changed([lever] * size) == status, size
    reply = await api.client.put(f"{path}/policy", json={"natural_language_rules": "x" * 4_001})
    assert reply.status_code == 422
    reply = await api.client.post(
        ROUTES, json=business_body("long") | {"natural_language_policy": "x" * 4_001}
    )
    assert reply.status_code == 422


async def test_a_table_that_adds_a_business_counts_against_the_address(api: Api) -> None:
    api.app.state.score_limiter.limit = 1
    body = business_body("mine")
    config = json.dumps({name: value for name, value in body.items() if name != "rows"})
    send = {"file": ("t.csv", pd.DataFrame(body["rows"]).to_csv(index=False).encode())}
    assert (await api.client.post(ROUTES, data={"config": config}, files=send)).status_code == 201
    assert (await api.client.post(ROUTES, data={"config": config}, files=send)).status_code == 429


async def test_a_written_screen_stops_at_the_days_limit_and_an_unknown_price_is_the_dearer_one(
    token_factory: ScriptedTokenFactory,
) -> None:
    llm = token_factory.llm()
    await llm.connect()
    assert llm.price("unknown/model") == (PRICES.super_in.usd, PRICES.super_out.usd)
    llm.daily.limit_usd = 0
    with pytest.raises(LlmSpent):
        async for _ in llm.stream(
            "fast", [{"role": "user", "content": "a screen"}], LlmUsage(), max_tokens=9
        ):
            pass
    assert not token_factory.requests


async def test_a_call_that_generated_nothing_gives_its_reservation_back() -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={"object": "list", "data": [{"id": name, "object": "model"} for name in LISTED_MODELS]},
            )
        if isinstance(outcome, int):
            return httpx.Response(outcome, json={"error": {"message": "no"}}, headers={"retry-after": "0"})
        raise outcome("gone", request=request)

    llm = NebiusLLM("k", TOKEN_FACTORY, http_client=httpx.AsyncClient(transport=httpx.MockTransport(answer)))
    await llm.connect()
    llm.client = llm.client.with_options(max_retries=0)
    hello = [{"role": "user", "content": "hello"}]

    async def spent_by_one() -> tuple[float, float]:
        before = llm.daily.spent()
        with pytest.raises(LlmUnavailable):
            await llm.chat("fast", hello, LlmUsage())
        after_chat = llm.daily.spent()
        with pytest.raises(LlmUnavailable):
            async for _ in llm.stream("fast", hello, LlmUsage(), max_tokens=100):
                pass
        return after_chat - before, llm.daily.spent() - after_chat

    for outcome in (402, 429, httpx.ConnectError):
        assert await spent_by_one() == pytest.approx((0, 0)), outcome
    for outcome in (500, httpx.ReadTimeout):
        chat, streamed = await spent_by_one()
        assert chat > 0 and streamed > 0, outcome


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
        for visit in await session.scalars(select(GuestVisit)):
            visit.seen_at = created - timedelta(days=20)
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


async def age(api: Api, days: int) -> None:
    """Puts the businesses of guests, and everything said about them, `days` back."""
    then = datetime.now(UTC) - timedelta(days=days)
    async with api.app.state.sessions() as session:
        for visit in await session.scalars(select(GuestVisit)):
            visit.seen_at = then
        for activity in await session.scalars(select(Activity)):
            activity.created_at = then
        for workspace in await session.scalars(
            select(Workspace).where(Workspace.owner_guest_hash.is_not(None))
        ):
            workspace.created_at = then
        await session.commit()


async def test_a_business_from_before_visits_were_stored_gets_14_days_from_now(api: Api) -> None:
    assert (await add_business(api, "daily")).status_code == 201
    await age(api, 15)
    async with api.app.state.sessions() as session:
        await session.execute(delete(GuestVisit))
        await session.commit()
    now = datetime.now(UTC)
    await api.app.state.heartbeat.beat(now)
    await api.app.state.heartbeat.beat(now + timedelta(days=13))
    assert (await api.client.get(f"{ROUTES}/daily")).status_code == 200
    await age(api, 15)
    await api.app.state.heartbeat.beat(now)
    assert (await api.client.get(f"{ROUTES}/daily")).status_code == 404


async def test_using_a_business_in_any_way_keeps_it(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    api = api_with_llm
    for slug in ("asked", "read"):
        assert (await add_business(api, slug)).status_code == 201
    token_factory.replies = [{"content": "no"}]
    own = (await api.client.post(f"{ROUTES}/asked/own-ai", json=SORTER)).json()
    async with api.app.state.sessions() as session:
        opened_ai = await session.get(OwnAi, UUID(own["id"]))
        opened_ai.is_open = True
        session.add(
            OwnModel(
                own_ai_id=opened_ai.id,
                number=1,
                way="instructions",
                recipe={"prompt": "Sort it."},
                status="live",
            )
        )
        await session.commit()
    await age(api, 15)
    # Somebody else asks the open AI; the owner only reads a page of the other business.
    visitor = httpx.AsyncClient(transport=httpx.ASGITransport(app=api.app), base_url="http://api")
    token_factory.replies = [{"content": "a"}]
    async with visitor:
        path = f"/api/v1/own-ai/{own['slug']}/ask"
        assert (await visitor.post(path, json={"question": "Where is it?"})).status_code == 200
    assert (await api.client.get(f"{ROUTES}/read/decisions")).status_code == 200
    await api.app.state.heartbeat.beat(datetime.now(UTC))
    for slug in ("asked", "read"):
        assert (await api.client.get(f"{ROUTES}/{slug}")).status_code == 200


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
