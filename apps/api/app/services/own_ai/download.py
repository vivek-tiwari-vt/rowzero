"""Portable files for a checked text sorter. Never package a recipe, a stored path or exam rows."""

import json
import re
from collections import Counter
from collections.abc import Sequence
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from app.models.entities import OwnAi, OwnExample, OwnModel
from app.schemas.own_ai import HUB_NAME, RefereeReport
from app.services.own_ai import ways
from app.services.own_ai.hub import OPEN_LICENCES
from app.services.workspaces import Rejected

EXPORT_LICENCES = OPEN_LICENCES | {"cc0-1.0", "cc-by-4.0"}

README = """# Your RowZero text sorter

Unzip the files together. From that folder, run this command with Python 3.10 or newer.
It uses only the standard library and works offline.

    python3 predict.py "The carrier cancelled my shipment"

The JSON result gives the best label, a score for each label and a review flag.
If review is true, pause the automated action and ask a person to decide.
To reuse the model in a Python workflow, load it once and call predict for each message.

    from pathlib import Path
    from predict import Sorter

    sorter = Sorter(Path("model.json"))
    result = sorter.predict("The carrier cancelled my shipment")

Keep these files private. The model vocabulary can contain sensitive words and short phrases
from your examples. Anyone with a copy can run it even after you revoke an online link.

report.json lists the model version, the exam size, the verified macro F1 score out of 100,
the referee's outcome and any dataset credits. A caution means you should review the
evaluation in RowZero before relying on the predictions. Retain the credits and check
the source licences before sharing.
"""


def sources(rows: Sequence[OwnExample]) -> list[dict]:
    """Keep an unknown licence visible even when another import of the same dataset has one."""
    found = {}
    for row in rows:
        if row.credit is None and row.source not in ("hugging_face", "web"):
            continue
        credit = row.credit or {}
        title, licence = credit.get("title"), credit.get("licence")
        found[title, licence] = {"title": title, "licence": licence}
    return list(found.values())


def credits_for(own: OwnAi, model: OwnModel, rows: Sequence[OwnExample]) -> list[dict] | None:
    """None means the version cannot travel. An empty list means no attribution is needed."""
    if (
        own.kind != "sort"
        or model.way != "simple"
        or model.status not in ("tested", "live", "past")
        or not model.exam_answers
        or not model.exam_seal
        or not model.referee
        or model.referee.get("outcome") not in ("passed", "caution")
        or model.results.get("exam", {}).get("after") is None
        or model.recipe.get("licence_use") == "not_for_business"
        or not model.recipe.get("model")
        or not model.recipe.get("learned")
    ):
        return None
    if "sources" in model.recipe:
        captured = model.recipe["sources"]
        current = sources([row for row in rows if row.state != "removed"])
    else:
        # An older version needs its original learning rows. Retyping a deleted import cannot clear it.
        originals = [row for row in rows if row.created_at <= model.created_at]
        if not Counter(model.recipe["learned"]) <= Counter(row.question for row in originals):
            return None
        captured = sources(originals)
        current = sources(
            [row for row in rows if row.created_at > model.created_at and row.state != "removed"]
        )
    for source in captured + current:
        if source.get("licence") not in EXPORT_LICENCES or not re.fullmatch(
            HUB_NAME, source.get("title") or ""
        ):
            return None
    return [
        {
            "title": source["title"],
            "address": f"https://huggingface.co/datasets/{source['title']}",
            "licence": source["licence"],
        }
        for source in captured
    ]


def bundle(model: OwnModel, report: RefereeReport, credits: list[dict]) -> bytes:
    """Check the saved weights still give the verified answers before releasing the four fixed files."""
    fitted = ways.load(model.recipe["model"])
    answers = fitted.answer_many([row["question"] for row in model.exam_answers])
    if answers != [row["after"] for row in model.exam_answers]:
        raise Rejected("This sorter no longer gives the answers on its report. Train it again.")
    summary = {
        "model_number": model.number,
        "exam_rows": len(answers),
        "macro_f1": report.recomputed_score,
        "verification": report.outcome,
        "credits": credits,
    }
    output = BytesIO()
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("README.md", README)
        archive.writestr("predict.py", Path(__file__).with_name("portable.py").read_bytes())
        archive.writestr("model.json", fitted.dump())
        archive.writestr("report.json", json.dumps(summary, indent=2, allow_nan=False))
    return output.getvalue()
