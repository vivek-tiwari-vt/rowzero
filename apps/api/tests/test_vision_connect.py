import base64
import json

from app.services.vision import MAX_IMAGE_BYTES, image_mime
from tests.conftest import Api, ScriptedTokenFactory

V1 = "/api/v1"
DRAFT = {
    "description": "A table of inbound shipments with a status column.",
    "columns": {
        "shipment_id": "Shipment reference",
        "cargo_value_usd": "Declared value",
        "contact": "Broker contact",
    },
    "target_column": "status",
    "class_descriptions": {"on_time": "Cleared on schedule", "customs_hold": "Held at the border"},
    "sample_rows": [
        {
            "shipment_id": "SHP-1",
            "cargo_value_usd": 1200.5,
            "contact": "broker@example.com",
            "status": "on_time",
        },
        {
            "shipment_id": "SHP-2",
            "cargo_value_usd": 880,
            "contact": "Call 415-555-0134",
            "status": "customs_hold",
            "tags": ["a"],
        },
    ],
    "natural_language_policy": "Hold shipments above $2,500 unless the broker is pre-cleared.",
}


def sample(api: Api, name: str) -> bytes:
    return (api.app.state.settings.datasets_dir / "templates/generated/connect_samples" / name).read_bytes()


async def test_an_image_becomes_a_masked_draft(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    image = sample(api_with_llm, "table_shipments.png")
    token_factory.replies.append({"content": "<think>reading the table</think>" + json.dumps(DRAFT)})
    response = await api_with_llm.client.post(
        f"{V1}/workspaces/new_lane/ingest", files={"file": ("shipments.png", image, "image/png")}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["kind"] == "image" and body["schema_profile"] is None
    draft = body["draft"]
    assert draft["model"] == "nvidia/Nemotron-3.5-Super-VL"
    assert draft["columns"] == DRAFT["columns"] and draft["target_column"] == "status"
    assert draft["natural_language_policy"] == DRAFT["natural_language_policy"]
    assert draft["usage"] == {"calls": 1, "prompt_tokens": 100, "completion_tokens": 20}
    rows = json.dumps(draft["sample_rows"])
    assert "broker@example.com" not in rows and "415-555-0134" not in rows
    assert draft["sample_rows"][0]["shipment_id"] == "SHP-1" and draft["sample_rows"][1]["tags"] == "['a']"

    [request] = token_factory.requests
    text, picture = request["messages"][0]["content"]
    assert "sample_rows" in text["text"]
    assert picture["image_url"]["url"] == "data:image/png;base64," + base64.b64encode(image).decode()
    assert request["chat_template_kwargs"] == {"enable_thinking": False}
    assert request["response_format"]["json_schema"]["name"] == "workspace_draft"


async def test_a_draft_missing_its_fields_or_an_oversized_image_is_refused(
    api_with_llm: Api, token_factory: ScriptedTokenFactory
) -> None:
    image = sample(api_with_llm, "memo_policy.png")
    token_factory.replies.append({"content": json.dumps({"columns": ["a", "b"]})})
    path = f"{V1}/workspaces/new_lane/ingest"
    broken = await api_with_llm.client.post(path, files={"file": ("memo.png", image, "image/png")})
    assert broken.status_code == 502 and "required fields" in broken.json()["detail"]

    huge = image + b"\x00" * MAX_IMAGE_BYTES
    refused = await api_with_llm.client.post(path, files={"file": ("big.png", huge, "image/png")})
    assert refused.status_code == 422 and "larger than 4 MB" in refused.json()["detail"]
    assert len(token_factory.requests) == 1


def test_images_are_recognised_by_their_bytes_not_their_name() -> None:
    assert image_mime(b"\x89PNG\r\n\x1a\n....") == "image/png"
    assert image_mime(b"\xff\xd8\xff\xe0....") == "image/jpeg"
    assert image_mime(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "image/webp"
    assert image_mime(b"id,amount\n1,2\n") is None
    assert image_mime(b"<svg xmlns='http://www.w3.org/2000/svg'/>") is None
