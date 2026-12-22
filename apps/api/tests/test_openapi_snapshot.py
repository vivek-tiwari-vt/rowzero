import ast
import json
import os
from pathlib import Path
from typing import Any

from pydantic.json_schema import models_json_schema

from app.config import REPO_ROOT, Settings
from app.main import create_app
from app.schemas.api import ARENA_EVENTS, STREAM_EVENTS
from app.schemas.screens import SCREEN_EVENTS

SNAPSHOT = REPO_ROOT / "apps/web/src/lib/api/openapi.json"
APP = Path(__file__).parent.parent / "app"
CHANGED = "The API contract changed. Run `make gen-api-types` and commit the result."


def contract() -> dict[str, Any]:
    """The routes' OpenAPI document plus the models only the event streams carry, and the event names."""
    document = create_app(Settings(_env_file=None)).openapi()
    events = STREAM_EVENTS | ARENA_EVENTS | SCREEN_EVENTS
    _, defs = models_json_schema(
        [(model, "serialization") for model in events.values()], ref_template="#/components/schemas/{model}"
    )
    schemas = document["components"]["schemas"]
    for name, schema in defs["$defs"].items():
        schemas.setdefault(name, schema)
    document["x-sse-events"] = {event: model.__name__ for event, model in events.items()}
    return document


def rendered(document: dict[str, Any]) -> str:
    return json.dumps(document, indent=2, sort_keys=True) + "\n"


def test_the_committed_openapi_document_matches_the_api() -> None:
    text = rendered(contract())
    if os.environ.get("UPDATE_OPENAPI") == "1":
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.write_text(text)
        return
    assert SNAPSHOT.is_file() and SNAPSHOT.read_text() == text, CHANGED


def test_every_sse_payload_has_a_schema_in_the_document() -> None:
    document = contract()
    schemas = document["components"]["schemas"]
    assert set(document["x-sse-events"].values()) <= set(schemas)
    for name in (
        "ArenaSummary",
        "LaneMetrics",
        "ArenaProgress",
        "ArenaError",
        "StreamState",
        "WorkspaceKpis",
    ):
        assert name in schemas


def published_event_names() -> set[str]:
    """Event names written in the code: `.publish(slug, "name", ...)`, `yield`/`return ("name", ...)`, `{"event": "name"}`."""
    names = set()
    for path in APP.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.Call) and getattr(node.func, "attr", "") == "publish":
                names.add(node.args[1].value)
            elif isinstance(node, ast.Yield | ast.Return) and isinstance(node.value, ast.Tuple):
                first = node.value.elts[0]
                if isinstance(first, ast.Constant) and isinstance(first.value, str):
                    names.add(first.value)
            elif isinstance(node, ast.Dict):
                for key, value in zip(node.keys, node.values, strict=True):
                    if (
                        isinstance(key, ast.Constant)
                        and key.value == "event"
                        and isinstance(value, ast.Constant)
                    ):
                        names.add(value.value)
    return names


def test_every_event_the_code_publishes_is_in_x_sse_events() -> None:
    published = published_event_names()
    assert {
        "decision_created",
        "workspace_kpis",
        "arena_progress",
        "arena_summary",
        "arena_error",
    } <= published
    assert published <= set(contract()["x-sse-events"])
    assert set(contract()["x-sse-events"]) <= published, "an event is declared but nothing publishes it"
