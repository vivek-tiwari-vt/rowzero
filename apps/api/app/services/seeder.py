import json
import uuid
from pathlib import Path

import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import ROW_SPLITS, AnchorRow, Policy, Workspace, WorkspaceRow
from app.schemas.seed import SeedTemplate
from app.services.profiler import profile_frame, redact_row

GENERATED = Path("templates") / "generated"


def load_templates(datasets_dir: Path) -> list[SeedTemplate]:
    generated = datasets_dir / GENERATED
    manifest = json.loads((generated / "manifest.json").read_text(encoding="utf-8"))
    return [
        SeedTemplate.model_validate_json((generated / f"{entry['slug']}.json").read_text(encoding="utf-8"))
        for entry in manifest["templates"]
    ]


async def add_template(
    session: AsyncSession,
    template: SeedTemplate,
    pii_key: bytes,
    slug: str | None = None,
    name: str | None = None,
    owner_team_id: uuid.UUID | None = None,
) -> Workspace:
    """Adds one template as a business: a public demo unless an owning team is given. The caller commits."""
    rows = template.anchors + template.validation + template.stream + template.holdout
    profile = profile_frame(pd.DataFrame(rows), target_column=template.target_column)
    for column in profile.columns:
        column.description = template.column_descriptions.get(column.name, "")
    outcomes = {template.target_column, template.regression_column}
    zero_day_start = {
        "stream": template.zero_day.stream_start,
        "holdout": template.zero_day.holdout_start,
    }
    evidence = {(ref.split, ref.row_id): ref.image for ref in template.evidence}
    workspace = Workspace(
        slug=slug or template.slug,
        name=name or template.name,
        industry_template=template.slug,
        value_at_risk_column=template.value_at_risk_column,
        schema_profile=profile.model_dump(),
        controllable_levers=[lever.model_dump() for lever in template.controllable_levers],
        owner_team_id=owner_team_id,
    )
    session.add(workspace)
    await session.flush()
    session.add(
        Policy(
            workspace_id=workspace.id,
            version=1,
            natural_language_rules=template.natural_language_policy,
            target_column=template.target_column,
            regression_column=template.regression_column,
            class_definitions=template.class_descriptions,
            safe_classes=template.safe_classes,
        )
    )
    for anchor in template.anchors:
        features = {name: value for name, value in anchor.items() if name != template.target_column}
        session.add(
            AnchorRow(
                workspace_id=workspace.id,
                row_payload=redact_row(features, profile, pii_key),
                assigned_label=anchor[template.target_column],
                source="seed",
            )
        )
    for split in ROW_SPLITS:
        for position, row in enumerate(getattr(template, split)):
            features = {name: value for name, value in row.items() if name not in outcomes}
            session.add(
                WorkspaceRow(
                    workspace_id=workspace.id,
                    split=split,
                    position=position,
                    external_row_id=str(row[template.id_column]),
                    masked_payload=redact_row(features, profile, pii_key),
                    ground_truth_label=row[template.target_column],
                    ground_truth_amount=row.get(template.regression_column),
                    is_zero_day=split in zero_day_start and position >= zero_day_start[split],
                    evidence_image=evidence.get((split, str(row[template.id_column]))),
                )
            )
    return workspace


async def seed_if_empty(session: AsyncSession, datasets_dir: Path, pii_key: bytes) -> int:
    """Load the generated industry templates into an empty database. Returns the number of workspaces added."""
    if await session.scalar(select(func.count()).select_from(Workspace)):
        return 0
    templates = load_templates(datasets_dir)
    for template in templates:
        await add_template(session, template, pii_key)
    await session.commit()
    return len(templates)
