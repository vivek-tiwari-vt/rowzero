from datetime import UTC, datetime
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
from app.schemas.apps import Message
from app.services.access import Viewer
from app.services.active_learning import record_feedback
from app.services.activity import record
from app.services.automations import answer
from app.services.deliveries import messages, switched
from app.services.forensics_agent import decision_facts, investigate, sandbox_tables
from app.services.forensics_sandbox import ForensicsSandbox
from app.services.seeder import GENERATED
from app.services.tracing import current_trace_id, recorder
from app.services.vision import image_mime
from app.services.workspaces import (
    active_policy,
    decision_out,
    enabled_anchors,
    get_decision,
    recent_decisions,
    workspace_kpis,
)

router = APIRouter(prefix="/decisions")


async def answered(request: Request, decision_id: UUID, who: Viewer, action_index: int | None) -> DecisionOut:
    state = request.app.state
    async with state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        waiting = await answer(session, who, decision, workspace, action_index)
        if waiting:
            with recorder.step("send_to_app", part="apps"):
                await state.sender.send(waiting)
        out = decision_out(decision, workspace)
        kpis = await workspace_kpis(session, workspace)
    state.streams.publish(workspace.slug, "decision_updated", out)
    state.streams.publish(workspace.slug, "workspace_kpis", kpis)
    return out


@router.get("/{decision_id}")
async def decision(decision_id: UUID, request: Request, who: Who) -> DecisionOut:
    async with request.app.state.sessions() as session:
        return decision_out(*await get_decision(session, decision_id, who))


@router.post("/{decision_id}/approve")
async def approve(decision_id: UUID, body: ApproveRequest, request: Request, who: Approver) -> DecisionOut:
    """Marks the recommended action (index 0) or an alternative (1, 2) as executed and sends it to the apps
    that are on. The action's delta_ev_usd is the expected recovery that is logged.
    """
    return await answered(request, decision_id, who, body.action_index)


@router.post("/{decision_id}/decline")
async def decline(decision_id: UUID, request: Request, who: Approver) -> DecisionOut:
    return await answered(request, decision_id, who, None)


@router.get("/{decision_id}/messages")
async def decision_messages(decision_id: UUID, request: Request, who: Who) -> list[Message]:
    """The exact text each app would get about this order's fix. Empty when the order has none."""
    async with request.app.state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        on = await switched(session, workspace)
        return await messages(session, decision, workspace, on, datetime.now(UTC))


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
        record(
            session,
            "correction_learned",
            who,
            workspace,
            decision,
            trace_id=current_trace_id(),
            problem=body.corrected_label,
            f1_before=lift.f1_before,
            f1_after=lift.f1_after,
        )
        await session.commit()
    state.streams.publish(
        workspace.slug,
        "active_learning_lift",
        ActiveLearningLift(**lift.model_dump(), decision_id=decision_id),
    )
    return lift


@router.post("/{decision_id}/forensics")
async def forensics(decision_id: UUID, request: Request, who: Approver) -> ForensicBrief:
    """Has the reasoning model query a read-only copy of the workspace and returns only what the queries support."""
    limit_forensics(request)
    state = request.app.state
    async with state.sessions() as session:
        decision, workspace = await get_decision(session, decision_id, who)
        state.llm.model("reasoning")
        with recorder.run(
            "investigate", part="ai", workspace_id=workspace.id, decision_id=decision.id
        ) as run:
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
            # Read all it needs: no connection waits for the model.
            await session.commit()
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
            record(
                session,
                "investigation_run",
                who,
                workspace,
                decision,
                trace_id=run.trace_id,
            )
            await session.commit()
            return brief
