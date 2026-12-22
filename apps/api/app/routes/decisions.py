from uuid import UUID

from fastapi import APIRouter, Request

from app.routes.deps import Approver, Who, limit_forensics, limit_scores
from app.schemas.api import (
    ActiveLearningLift,
    ApproveRequest,
    DecisionOut,
    FeedbackRequest,
    FeedbackResponse,
    ForensicBrief,
)
from app.services.active_learning import record_feedback
from app.services.forensics_agent import decision_facts, investigate, sandbox_tables
from app.services.forensics_sandbox import ForensicsSandbox
from app.services.seeder import GENERATED
from app.services.vision import image_mime
from app.services.workspaces import (
    Conflict,
    active_policy,
    decision_out,
    enabled_anchors,
    get_decision,
    recent_decisions,
    workspace_kpis,
)

router = APIRouter(prefix="/decisions")
APPROVABLE = ("awaiting_approval", "shadow_logged")


@router.post("/{decision_id}/approve")
async def approve(decision_id: UUID, body: ApproveRequest, request: Request, who: Approver) -> DecisionOut:
    """Marks the recommended action (index 0) or an alternative (1, 2) as executed.

    Nothing is sent to an outside system; the action's delta_ev_usd is the expected recovery that is logged.
    """
    async with request.app.state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        if decision.execution_status not in APPROVABLE:
            raise Conflict(
                f"This decision is {decision.execution_status!r}; only one that is awaiting approval "
                "or was logged in shadow mode can be approved."
            )
        actions = [decision.recommended_action, *decision.alternative_actions]
        if body.action_index >= len(actions):
            raise Conflict(
                f"This decision has {len(actions)} action(s); there is no action {body.action_index}."
            )
        decision.executed_action = actions[body.action_index]
        decision.execution_status = "approved"
        await session.commit()
        approved = decision_out(decision, workspace)
        kpis = await workspace_kpis(session, workspace)
    request.app.state.streams.publish(workspace.slug, "workspace_kpis", kpis)
    return approved


@router.post("/{decision_id}/feedback")
async def feedback(
    decision_id: UUID, body: FeedbackRequest, request: Request, who: Approver
) -> FeedbackResponse:
    """Teaches the model the operator's label for this row and reports validation Macro-F1 before and after."""
    limit_scores(request)
    state = request.app.state
    async with state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        lift = await record_feedback(
            session, state.gpu, decision, workspace, body.corrected_label, body.rationale
        )
        await session.commit()
    state.streams.publish(
        workspace.slug,
        "active_learning_lift",
        ActiveLearningLift(**lift.model_dump(), decision_id=decision_id),
    )
    return lift


@router.post("/{decision_id}/forensics")
async def forensics(decision_id: UUID, request: Request, who: Who) -> ForensicBrief:
    """Has the reasoning model query a read-only copy of the workspace and returns only what the queries support."""
    limit_forensics(request)
    state = request.app.state
    async with state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        state.llm.model("reasoning")
        policy = await active_policy(session, workspace)
        sandbox = ForensicsSandbox(
            sandbox_tables(
                await recent_decisions(session, workspace), await enabled_anchors(session, workspace)
            )
        )
        evidence = None
        if decision.evidence_image:
            folder = (state.settings.datasets_dir / GENERATED / "evidence").resolve()
            path = (state.settings.datasets_dir / GENERATED / decision.evidence_image).resolve()
            if path.is_relative_to(folder) and path.is_file():
                data = path.read_bytes()
                evidence = (data, image_mime(data) or "image/png")
        try:
            brief = await investigate(
                state.llm,
                sandbox,
                decision_facts(decision, workspace, policy),
                evidence,
                decision.evidence_image if evidence else None,
            )
        finally:
            sandbox.close()
        decision.forensic_report = brief.model_dump(mode="json")
        await session.commit()
        return brief
