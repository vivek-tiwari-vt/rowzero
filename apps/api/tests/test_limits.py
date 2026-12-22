"""Spec "Limits": the public link cannot be filled up, taken down or used to spend the owner's money."""

import io
from typing import Any

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from test_api_endpoints import sse_events

from app.config import Settings
from app.main import create_app
from app.schemas.api import LlmUsage, WorkspaceCreate
from app.services import profiler
from app.services.gpu_client import GpuClient
from app.services.nebius_llm import LlmSpent
from conftest import Api, ScriptedTokenFactory, running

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
    assert shown["llm_per_day_usd"] == pytest.approx(shown["llm_today_usd"], abs=1e-6) > 0
    assert shown["arena_per_day_usd"] == pytest.approx(shown["arena_today_usd"], abs=1e-6) > 0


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
