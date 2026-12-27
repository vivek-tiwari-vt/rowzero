import json

import httpx
import pytest

from app.schemas.api import LlmUsage
from app.services.nebius_llm import (
    FAST_PRIORITY,
    REASONING_PRIORITY,
    LlmReplyInvalid,
    LlmUnavailable,
    NebiusLLM,
    ask_own_model,
    image_part,
    normalize_slug,
    parse_json,
    pick_model,
    reply_text,
)
from tests.conftest import TOKEN_FACTORY, ScriptedTokenFactory

DECEMBER = ["nvidia/Nemotron-3_5-Lightning", "zai-org/GLM-5.4", "nvidia/Nemotron-3.5-Super-VL"]
OLDER = [
    "nvidia/nemotron-3-super-120b-a12b",
    "nvidia/Nemotron-3-Ultra-550b-a55b",
    "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B",
    "openai/gpt-oss-120b",
]


@pytest.mark.parametrize(
    ("listed", "fast", "reasoning"),
    [
        (DECEMBER, "nvidia/Nemotron-3_5-Lightning", "nvidia/Nemotron-3.5-Super-VL"),
        (OLDER, "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B", "nvidia/Nemotron-3-Ultra-550b-a55b"),
        (OLDER + DECEMBER, "nvidia/Nemotron-3_5-Lightning", "nvidia/Nemotron-3.5-Super-VL"),
        (
            ["nvidia/nemotron-3-super-120b-a12b"],
            "nvidia/nemotron-3-super-120b-a12b",
            "nvidia/nemotron-3-super-120b-a12b",
        ),
        (
            ["nvidia/Nemotron-4-Flash", "nvidia/nemotron-mini"],
            "nvidia/Nemotron-4-Flash",
            "nvidia/Nemotron-4-Flash",
        ),
        (["openai/gpt-oss-120b", "zai-org/GLM-5.4"], None, None),
        ([], None, None),
    ],
)
def test_models_are_picked_by_priority_from_what_is_listed(listed, fast, reasoning) -> None:
    assert pick_model(listed, FAST_PRIORITY) == fast
    assert pick_model(listed, REASONING_PRIORITY) == reasoning


def test_slugs_match_whatever_the_punctuation_and_case() -> None:
    assert normalize_slug("nvidia/Nemotron-3_5-Lightning") == normalize_slug("NVIDIA/nemotron-3.5-lightning")
    assert (
        pick_model(DECEMBER, FAST_PRIORITY, override="NVIDIA/NEMOTRON-3-5-SUPER-VL")
        == "nvidia/Nemotron-3.5-Super-VL"
    )
    assert pick_model(DECEMBER, FAST_PRIORITY, override="acme/private-endpoint") == "acme/private-endpoint"


def test_reply_text_joins_parts_and_drops_thinking() -> None:
    assert reply_text('<think>step one\nstep two</think>\n{"a": 1}') == '{"a": 1}'
    assert (
        reply_text([{"type": "text", "text": "<think>x</think>Hello"}, {"type": "text", "text": " there"}])
        == "Hello there"
    )
    assert reply_text("answer <think>cut off before the closing tag") == "answer"
    assert reply_text(None) == ""


def test_json_is_found_inside_fences_and_prose() -> None:
    assert parse_json('Here it is:\n```json\n{"label": "ok", "n": [1, 2]}\n```\nDone.') == {
        "label": "ok",
        "n": [1, 2],
    }
    for bad in ("no braces here", "{broken: json}", "} {"):
        with pytest.raises(LlmReplyInvalid):
            parse_json(bad)


async def test_without_a_key_nothing_is_called_and_features_explain_themselves() -> None:
    llm = NebiusLLM("", TOKEN_FACTORY)
    await llm.connect()
    assert llm.health().model_dump() == {
        "connected": False,
        "base_url": TOKEN_FACTORY,
        "fast_model": None,
        "reasoning_model": None,
    }
    with pytest.raises(LlmUnavailable, match="Not connected: this needs Nebius Token Factory"):
        await llm.chat("fast", [{"role": "user", "content": "hi"}], LlmUsage())


async def test_model_discovery_asks_for_verbose_and_falls_back() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        assert request.headers["authorization"] == "Bearer test-key"
        if "verbose" in request.url.query.decode():
            return httpx.Response(400, json={"error": {"message": "unknown parameter"}})
        return httpx.Response(
            200, json={"object": "list", "data": [{"id": name, "object": "model"} for name in OLDER]}
        )

    llm = NebiusLLM(
        "test-key", TOKEN_FACTORY, http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )
    await llm.connect()
    assert seen[0] == f"{TOKEN_FACTORY}/models?verbose=true" and seen[-1] == f"{TOKEN_FACTORY}/models"
    assert llm.health().fast_model == "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B"
    assert llm.health().reasoning_model == "nvidia/Nemotron-3-Ultra-550b-a55b"


async def test_a_rejected_key_leaves_the_app_running_unconnected() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "invalid api key"}})

    llm = NebiusLLM(
        "wrong", TOKEN_FACTORY, http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )
    await llm.connect()
    assert llm.health().connected is False
    with pytest.raises(LlmUnavailable):
        llm.model("reasoning")


async def test_overrides_win_over_discovery(token_factory: ScriptedTokenFactory) -> None:
    llm = NebiusLLM(
        "test-key",
        TOKEN_FACTORY,
        fast_override="zai-org/glm-5.4",
        reasoning_override="acme/custom",
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(token_factory.handle)),
    )
    await llm.connect()
    assert (llm.model("fast"), llm.model("reasoning")) == ("zai-org/GLM-5.4", "acme/custom")


async def test_structured_calls_switch_thinking_off_and_deep_calls_get_room(
    token_factory: ScriptedTokenFactory,
) -> None:
    llm = token_factory.llm()
    await llm.connect()
    usage = LlmUsage()
    token_factory.replies += [
        {"content": '<think>hm</think>{"ok": true}'},
        {"content": [{"type": "text", "text": "deep"}]},
    ]

    quick = await llm.chat(
        "fast", [{"role": "user", "content": "hi"}], usage, json_schema=("thing", {"type": "object"})
    )
    assert parse_json(quick.text) == {"ok": True}
    sent = token_factory.requests[0]
    assert sent["model"] == "nvidia/Nemotron-3_5-Lightning" and sent["temperature"] == 0
    assert sent["chat_template_kwargs"] == {"enable_thinking": False}
    assert sent["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "thing", "schema": {"type": "object"}, "strict": True},
    }
    assert sent["max_tokens"] == 1024

    deep = await llm.chat(
        "reasoning", [{"role": "user", "content": "why"}], usage, thinking=True, max_tokens=500
    )
    assert deep.text == "deep"
    sent = token_factory.requests[1]
    assert sent["model"] == "nvidia/Nemotron-3.5-Super-VL"
    assert sent["max_tokens"] >= 4096 and "chat_template_kwargs" not in sent
    assert usage.model_dump() == {"calls": 2, "prompt_tokens": 200, "completion_tokens": 40}


async def test_a_refused_json_schema_is_retried_as_a_json_object() -> None:
    formats: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200, json={"object": "list", "data": [{"id": name, "object": "model"} for name in DECEMBER]}
            )
        body = json.loads(request.content)
        formats.append(body["response_format"])
        if body["response_format"]["type"] == "json_schema":
            return httpx.Response(
                400, json={"error": {"message": "json_schema is not supported by this model"}}
            )
        return httpx.Response(
            200,
            json={
                "id": "x",
                "object": "chat.completion",
                "created": 0,
                "model": body["model"],
                "choices": [
                    {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "{}"}}
                ],
            },
        )

    llm = NebiusLLM(
        "test-key", TOKEN_FACTORY, http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )
    await llm.connect()
    reply = await llm.chat(
        "fast", [{"role": "user", "content": "hi"}], LlmUsage(), json_schema=("t", {"type": "object"})
    )
    assert reply.text == "{}"
    assert [item["type"] for item in formats] == ["json_schema", "json_object"]


async def test_a_failing_call_is_reported_as_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(
                200, json={"object": "list", "data": [{"id": name, "object": "model"} for name in DECEMBER]}
            )
        return httpx.Response(429, json={"error": {"message": "rate limited"}})

    llm = NebiusLLM(
        "test-key", TOKEN_FACTORY, http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler))
    )
    await llm.connect()
    with pytest.raises(LlmUnavailable, match="did not answer"):
        await llm.chat("fast", [{"role": "user", "content": "hi"}], LlmUsage())


def test_an_image_travels_as_a_base64_data_url() -> None:
    part = image_part(b"\x89PNG-bytes", "image/png")
    assert part == {"type": "image_url", "image_url": {"url": "data:image/png;base64,iVBORy1ieXRlcw=="}}


@pytest.mark.parametrize(
    "address",
    [
        "203.0.113.7:8000",
        "http://endpoint.nebius.cloud",
        "https://",
        "https://user@endpoint.nebius.cloud",
        "https://endpoint.nebius.cloud.invalid",
        "https://evilnebius.cloud",
        "https://endpoint.nebius.cloud:bad",
        "https://endpoint.nebius.cloud?query=1",
        "https://endpoint.nebius.cloud#fragment",
    ],
)
async def test_a_legacy_endpoint_never_gets_the_token(address: str) -> None:
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: pytest.fail("unexpected call"))
    ) as client:
        with pytest.raises(LlmUnavailable, match="HTTPS"):
            await ask_own_model(address, "test-key", client, "Sort it", "Where?", 20)


async def test_an_owned_model_uses_its_managed_https_endpoint(token_factory: ScriptedTokenFactory) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://endpoint.nebius.cloud/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer test-key"
        return token_factory.handle(request)

    token_factory.replies.append({"content": "location"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert (
            await ask_own_model("https://endpoint.nebius.cloud/", "test-key", client, "Sort it", "Where?", 20)
            == "location"
        )
