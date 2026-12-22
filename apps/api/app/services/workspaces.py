from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import AnchorRow, ArenaRun, Policy, StreamDecision, Workspace, WorkspaceRow
from app.schemas.api import (
    AnchorOut,
    ArenaRunRecord,
    DecisionOut,
    LaneMetrics,
    PolicyOut,
    WorkspaceKpis,
    WorkspaceSummary,
)
from app.schemas.gpu import GPUContextBundle
from app.services.context_bundle import build_bundle

RECENT_DECISIONS = 50
RECENT_ARENA_RUNS = 20
NO_ACTION = "no_action"
EXECUTED = ("auto_executed", "approved")


class NotFound(LookupError):
    pass


class Conflict(RuntimeError):
    pass


class Rejected(ValueError):
    pass


async def get_workspace(session: AsyncSession, slug: str) -> Workspace:
    workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if workspace is None:
        raise NotFound(f"No workspace has the slug {slug!r}. GET /api/v1/workspaces lists them.")
    return workspace


async def active_policy(session: AsyncSession, workspace: Workspace) -> Policy:
    return (
        await session.scalars(
            select(Policy)
            .where(Policy.workspace_id == workspace.id, Policy.is_active)
            .order_by(Policy.version.desc())
        )
    ).first()


async def enabled_anchors(session: AsyncSession, workspace: Workspace) -> list[AnchorRow]:
    return list(
        await session.scalars(
            select(AnchorRow)
            .where(AnchorRow.workspace_id == workspace.id, AnchorRow.is_enabled)
            .order_by(AnchorRow.created_at, AnchorRow.id)
        )
    )


async def all_anchors(session: AsyncSession, workspace: Workspace) -> list[AnchorRow]:
    return list(
        await session.scalars(
            select(AnchorRow)
            .where(AnchorRow.workspace_id == workspace.id)
            .order_by(AnchorRow.created_at, AnchorRow.id)
        )
    )


async def live_bundle(session: AsyncSession, workspace: Workspace, policy: Policy) -> GPUContextBundle:
    return build_bundle(workspace, policy, await enabled_anchors(session, workspace))


async def rows_of(session: AsyncSession, workspace: Workspace, split: str) -> list[WorkspaceRow]:
    return list(
        await session.scalars(
            select(WorkspaceRow)
            .where(WorkspaceRow.workspace_id == workspace.id, WorkspaceRow.split == split)
            .order_by(WorkspaceRow.position)
        )
    )


async def get_decision(session: AsyncSession, decision_id) -> tuple[StreamDecision, Workspace]:
    found = (
        await session.execute(
            select(StreamDecision, Workspace)
            .join(Workspace, Workspace.id == StreamDecision.workspace_id)
            .where(StreamDecision.id == decision_id)
        )
    ).first()
    if found is None:
        raise NotFound(f"No decision has the id {decision_id}.")
    return found[0], found[1]


async def recent_decisions(session: AsyncSession, workspace: Workspace) -> list[StreamDecision]:
    return list(
        await session.scalars(
            select(StreamDecision)
            .where(StreamDecision.workspace_id == workspace.id)
            .order_by(StreamDecision.created_at.desc(), StreamDecision.id)
            .limit(RECENT_DECISIONS)
        )
    )


async def recent_arena_runs(session: AsyncSession, workspace: Workspace) -> list[ArenaRunRecord]:
    runs = await session.scalars(
        select(ArenaRun)
        .where(ArenaRun.workspace_id == workspace.id)
        .order_by(ArenaRun.created_at.desc(), ArenaRun.id)
        .limit(RECENT_ARENA_RUNS)
    )
    return [
        ArenaRunRecord(
            run_id=run.id,
            created_at=run.created_at,
            anchor_count=run.anchor_count,
            test_row_count=run.test_row_count,
            lanes=[
                LaneMetrics.model_validate(metrics)
                for metrics in (run.xgboost_metrics, run.csv_llm_metrics, run.rowzero_metrics)
            ],
        )
        for run in runs
    ]


def policy_out(policy: Policy) -> PolicyOut:
    return PolicyOut(
        version=policy.version,
        natural_language_rules=policy.natural_language_rules,
        target_column=policy.target_column,
        regression_column=policy.regression_column,
        class_definitions=policy.class_definitions,
        safe_classes=policy.safe_classes,
        risk_threshold=policy.risk_threshold,
        ood_threshold=policy.ood_threshold,
        execution_mode=policy.execution_mode,
        auto_approve_max_cost_usd=float(policy.auto_approve_max_cost_usd),
    )


def anchor_out(anchor: AnchorRow) -> AnchorOut:
    return AnchorOut.model_validate(anchor, from_attributes=True)


def decision_out(decision: StreamDecision, workspace: Workspace) -> DecisionOut:
    fields = {name: getattr(decision, name) for name in DecisionOut.model_fields if name != "workspace_slug"}
    return DecisionOut.model_validate(fields | {"workspace_slug": workspace.slug})


async def workspace_kpis(session: AsyncSession, workspace: Workspace) -> WorkspaceKpis:
    """Totals over every stored decision. Summed in Python so it reads the same on SQLite and Postgres."""
    stored = (
        await session.execute(
            select(StreamDecision.execution_status, StreamDecision.executed_action).where(
                StreamDecision.workspace_id == workspace.id
            )
        )
    ).all()
    executed = [action for status, action in stored if status in EXECUTED]
    return WorkspaceKpis(
        rows_scored=len(stored),
        risky_rows=sum(status != NO_ACTION for status, _ in stored),
        actions_executed=len(executed),
        net_value_saved_usd=sum(action["delta_ev_usd"] for action in executed),
    )


async def summary(session: AsyncSession, workspace: Workspace, is_yours: bool = False) -> WorkspaceSummary:
    policy = await active_policy(session, workspace)
    anchors = await session.scalar(
        select(func.count())
        .select_from(AnchorRow)
        .where(AnchorRow.workspace_id == workspace.id, AnchorRow.is_enabled)
    )
    return WorkspaceSummary(
        slug=workspace.slug,
        name=workspace.name,
        industry_template=workspace.industry_template,
        value_at_risk_column=workspace.value_at_risk_column,
        anchor_count=anchors,
        execution_mode=policy.execution_mode,
        policy_version=policy.version,
        is_yours=is_yours,
        is_stopped=workspace.is_stopped,
    )
