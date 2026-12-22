import json

import httpx
from sqlalchemy import func, select

from app.config import Settings
from app.main import create_app
from app.models.entities import AnchorRow, Policy, Workspace
from app.schemas.seed import SeedTemplate
from conftest import no_internet


async def count(session, entity) -> int:
    return await session.scalar(select(func.count()).select_from(entity))


async def test_startup_seeds_six_workspaces_once(settings: Settings, templates: list[SeedTemplate]) -> None:
    for _ in range(2):
        hub = httpx.AsyncClient(transport=httpx.MockTransport(no_internet))
        app = create_app(settings, hub_http=hub)
        async with app.router.lifespan_context(app), app.state.sessions() as session:
            assert await count(session, Workspace) == 6
            assert await count(session, Policy) == 6
            assert await count(session, AnchorRow) == 6 * 32

    app = create_app(settings, hub_http=httpx.AsyncClient(transport=httpx.MockTransport(no_internet)))
    async with app.router.lifespan_context(app), app.state.sessions() as session:
        for template in templates:
            workspace = await session.scalar(select(Workspace).where(Workspace.slug == template.slug))
            assert workspace.name == template.name
            assert workspace.value_at_risk_column == template.value_at_risk_column
            assert [lever["column"] for lever in workspace.controllable_levers] == [
                lever.column for lever in template.controllable_levers
            ]
            masked = {
                column["name"] for column in workspace.schema_profile["columns"] if column["pii_masked"]
            }
            assert masked == set(template.pii_columns)

            policies = (
                await session.scalars(select(Policy).where(Policy.workspace_id == workspace.id))
            ).all()
            assert [(policy.version, policy.is_active, policy.execution_mode) for policy in policies] == [
                (1, True, "copilot")
            ]
            assert policies[0].natural_language_rules == template.natural_language_policy
            assert policies[0].class_definitions == template.class_descriptions
            assert policies[0].safe_classes == template.safe_classes
            assert (policies[0].risk_threshold, policies[0].ood_threshold) == (0.45, 0.78)
            assert policies[0].created_at is not None

            anchors = (
                await session.scalars(select(AnchorRow).where(AnchorRow.workspace_id == workspace.id))
            ).all()
            assert {anchor.source for anchor in anchors} == {"seed"}
            assert all(anchor.is_enabled for anchor in anchors)
            assert sorted(anchor.assigned_label for anchor in anchors) == sorted(
                row[template.target_column] for row in template.anchors
            )
            assert set(template.classes) == {anchor.assigned_label for anchor in anchors}
            stored = json.dumps([anchor.row_payload for anchor in anchors])
            assert template.target_column not in stored
            for row in template.anchors:
                for column in template.pii_columns:
                    assert str(row[column]) not in stored
