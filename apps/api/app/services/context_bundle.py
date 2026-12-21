from collections.abc import Sequence

from app.models.entities import AnchorRow, Policy, Workspace
from app.schemas.gpu import AnchorRowSpec, GPUContextBundle
from app.schemas.profile import SchemaProfile

FEATURE_KINDS = ("numeric", "categorical", "free_text")


def feature_kinds(workspace: Workspace, policy: Policy) -> dict[str, str]:
    """The columns a model may see: no id, timestamp, PII or outcome column."""
    outcomes = {policy.target_column, policy.regression_column}
    profile = SchemaProfile.model_validate(workspace.schema_profile)
    return {
        column.name: column.kind
        for column in profile.columns
        if column.kind in FEATURE_KINDS and not column.pii_masked and column.name not in outcomes
    }


def build_bundle(
    workspace: Workspace, policy: Policy, anchors: Sequence[AnchorRow], workspace_id: str | None = None
) -> GPUContextBundle:
    """What the worker needs to score rows of this workspace, from the rows stored in Postgres."""
    kinds = feature_kinds(workspace, policy)
    profile = SchemaProfile.model_validate(workspace.schema_profile)
    sent = set(kinds) | {policy.regression_column}
    return GPUContextBundle(
        workspace_id=workspace_id or workspace.slug,
        policy_version=policy.version,
        task_type="hybrid" if policy.regression_column else "classification",
        target_column=policy.target_column,
        regression_column=policy.regression_column,
        natural_language_policy=policy.natural_language_rules,
        column_descriptions={
            column.name: column.description for column in profile.columns if column.name in kinds
        },
        class_descriptions=policy.class_definitions,
        safe_classes=policy.safe_classes,
        column_kinds=kinds,
        anchors=[
            AnchorRowSpec(
                row_data={name: value for name, value in anchor.row_payload.items() if name in sent},
                label=anchor.assigned_label,
                rationale=anchor.operator_rationale,
            )
            for anchor in anchors
            if anchor.is_enabled
        ],
    )
