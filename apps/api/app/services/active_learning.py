from sklearn.metrics import f1_score
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import FeedbackResponse
from app.schemas.gpu import GPUContextBundle
from app.services.gpu_client import GpuClient
from app.services.scoring import Meter, score_features
from app.services.workspaces import Conflict, Rejected, active_policy, enabled_anchors, live_bundle, rows_of


async def macro_f1(
    gpu: GpuClient, bundle: GPUContextBundle, labelled: list[WorkspaceRow], meter: Meter
) -> float | None:
    """Macro-F1 of the bundle on labelled rows, over the classes those rows hold. None when there are no rows."""
    if not labelled:
        return None
    scores = await score_features(gpu, bundle, [row.masked_payload for row in labelled], meter)
    truth = [row.ground_truth_label for row in labelled]
    predicted = [score.predicted_class for score in scores]
    return float(f1_score(truth, predicted, labels=sorted(set(truth)), average="macro", zero_division=0))


async def record_feedback(
    session: AsyncSession,
    gpu: GpuClient,
    decision: StreamDecision,
    workspace: Workspace,
    corrected_label: str,
    rationale: str | None,
) -> FeedbackResponse:
    """Promotes the decision's row to an anchor, refreshes the worker and measures the validation slice both ways."""
    policy = await active_policy(session, workspace)
    if corrected_label not in policy.class_definitions:
        raise Rejected(
            f"{corrected_label!r} is not a class of this workspace. Classes: {sorted(policy.class_definitions)}."
        )
    if decision.ground_truth_label is not None:
        raise Conflict(f"This decision already has feedback ({decision.ground_truth_label!r}).")
    validation = [row for row in await rows_of(session, workspace, "validation") if row.ground_truth_label]
    meter = Meter()
    before = await macro_f1(gpu, await live_bundle(session, workspace, policy), validation, meter)

    source = "confirm" if corrected_label == decision.predicted_class else "override"
    session.add(
        AnchorRow(
            workspace_id=workspace.id,
            row_payload=decision.masked_payload,
            assigned_label=corrected_label,
            operator_rationale=rationale,
            source=source,
        )
    )
    decision.ground_truth_label = corrected_label
    await session.flush()
    bundle = await live_bundle(session, workspace, policy)
    synced, _ = await gpu.sync(bundle)
    after = await macro_f1(gpu, bundle, validation, meter)
    return FeedbackResponse(
        anchor_count=len(await enabled_anchors(session, workspace)),
        anchor_source=source,
        f1_before=before,
        f1_after=after,
        validation_rows=len(validation),
        engine_used=synced.engine_used,
    )
