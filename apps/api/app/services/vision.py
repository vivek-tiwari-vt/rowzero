from typing import Any

import pandas as pd
from pydantic import BaseModel, ValidationError

from app.schemas.api import LlmUsage, VisionDraft
from app.services.nebius_llm import LlmReplyInvalid, NebiusLLM, image_part, parse_json
from app.services.profiler import profile_frame, redact_row

MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_SAMPLE_ROWS = 12
PROMPT = """This image shows business data: a table, a dashboard, a form or a policy memo.
Draft a monitoring workspace from it as one JSON object with exactly these keys:
description (one sentence on what the image shows),
columns (an object: column name -> what it holds),
target_column (the column an operator would want predicted, or null),
class_descriptions (an object: outcome class -> what it means; at least two when a target exists),
sample_rows (up to 12 rows you can read off the image, each an object keyed by column name; copy values, invent none),
natural_language_policy (the rules or exceptions the image states or implies, in plain English)."""


class DraftBody(BaseModel):
    description: str
    columns: dict[str, str]
    target_column: str | None = None
    class_descriptions: dict[str, str] = {}
    sample_rows: list[dict[str, Any]] = []
    natural_language_policy: str = ""


def image_mime(data: bytes) -> str | None:
    """The image type by its first bytes, or None when it is not a PNG, JPEG or WebP."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def scalar(value: Any) -> Any:
    return value if value is None or isinstance(value, str | int | float | bool) else str(value)


async def draft_from_image(llm: NebiusLLM, data: bytes, mime: str, pii_key: bytes) -> VisionDraft:
    """Asks the vision model for a draft schema, sample rows and policy. Sample rows are PII-masked before they return."""
    usage = LlmUsage()
    reply = await llm.chat(
        "reasoning",
        [{"role": "user", "content": [{"type": "text", "text": PROMPT}, image_part(data, mime)]}],
        usage,
        json_schema=("workspace_draft", DraftBody.model_json_schema()),
        max_tokens=2500,
    )
    try:
        body = DraftBody.model_validate(parse_json(reply.text))
    except ValidationError as error:
        raise LlmReplyInvalid("The model's draft does not have the required fields. Try again.") from error
    rows = [
        {name: scalar(value) for name, value in row.items()} for row in body.sample_rows[:MAX_SAMPLE_ROWS]
    ]
    if rows:
        profile = profile_frame(pd.DataFrame(rows))
        rows = [redact_row(row, profile, pii_key) for row in rows]
    return VisionDraft(
        **body.model_dump(exclude={"sample_rows"}),
        sample_rows=rows,
        model=llm.model("reasoning"),
        usage=usage,
    )
