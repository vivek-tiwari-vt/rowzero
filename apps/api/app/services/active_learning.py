from sklearn.metrics import f1_score
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import FeedbackResponse
from app.schemas.gpu import GPUContextBundle
from app.services.gpu_client import GpuClient
from app.services.scoring import Meter, score_features
from app.services.workshop.live import LiveScorer, live_models, scorer_for
from app.services.workshop.pool import exam_rows, labelled
from app.services.workspaces import Conflict, Rejected, active_policy, enabled_anchors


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
    """Stores the correction as an example and measures the model at work both ways, on rows it did not
    learn from: the checking rows for the built-in model, the exam rows while a model is live, which
    learned from the checking rows too.

    The NVIDIA model reads it from the next order on; a trained model waits for the next run."""
    policy = await active_policy(session, workspace)
    if corrected_label not in policy.class_definitions:
        raise Rejected("That is not one of this business's answers.")
    if decision.ground_truth_label is not None:
        raise Conflict("Someone already said what this order was.")
    meter = Meter()
    scorer, bundle = await scorer_for(session, workspace, policy, gpu)
    trained = scorer.trained.get("problem") if isinstance(scorer, LiveScorer) else None
    # A live reading model is not among `trained`, so the record of what is live decides.
    if any(m.job == "problem" for m in await live_models(session, workspace)):
        rows = await exam_rows(session, workspace)
    else:
        rows = await labelled(session, workspace, "validation")
    # No connection waits for the scoring engine, here or below.
    await session.commit()
    before = await macro_f1(scorer, bundle, rows, meter)

    source = "confirm" if corrected_label == decision.predicted_class else "override"

    async def correct(order: StreamDecision) -> None:
        session.add(
            AnchorRow(
                workspace_id=workspace.id,
                row_payload=order.masked_payload,
                assigned_label=corrected_label,
                operator_rationale=rationale,
                source=source,
            )
        )
        order.ground_truth_label = corrected_label
        await session.flush()

    # Written to see what the examples become, and taken back: it is stored only if the worker takes it.
    order_id = decision.id
    await correct(decision)
    scorer, bundle = await scorer_for(session, workspace, policy, gpu)
    anchor_count = len(await enabled_anchors(session, workspace))
    # Detached first, so that what was loaded stays readable.
    session.expunge_all()
    await session.rollback()
    # A blend left out because another engine answered for a member: the built-in model is at work.
    if trained and meter.last and meter.last.engine_used != trained.label:
        trained = None
    # A fully trained business is corrected even while the worker is down.
    synced = None
    if trained is None or scorer.needs_worker:
        synced, _ = await gpu.sync(bundle)
    after = before if trained else await macro_f1(scorer, bundle, rows, meter)
    order = await session.get(StreamDecision, order_id)
    if order is None or order.ground_truth_label is not None:
        raise Conflict("Someone else changed this order in the meantime.")
    await correct(order)
    return FeedbackResponse(
        applies="next_run" if trained else "now",
        anchor_count=anchor_count,
        anchor_source=source,
        f1_before=before,
        f1_after=after,
        validation_rows=len(rows),
        engine_used=trained.label if trained else synced.engine_used,
    )
