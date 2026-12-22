"""Puts a demo business back as it was seeded. Its orders and its record stay."""

from datetime import datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import (
    Activity,
    AnchorRow,
    AutomationRule,
    ConnectedApp,
    Delivery,
    Policy,
    StreamDecision,
    TrainedModel,
    WebAnswer,
    Workflow,
    WorkflowRun,
    Workspace,
)
from app.schemas.seed import SeedTemplate
from app.services.access import SYSTEM
from app.services.activity import record, utc
from app.services.seeder import load_templates
from app.services.workflows import Engine
from app.services.workspaces import Conflict, active_policy

IDLE = timedelta(minutes=60)


async def restore(
    session: AsyncSession, workspace: Workspace, templates: list[SeedTemplate], engine: Engine
) -> tuple[bool, list[WorkflowRun]]:
    """Rules, limit, mode, stop switch, workflows and their open runs, apps, live models, examples, corrections
    and the answers to found pages.

    A fix that Stop was holding is not sent by releasing it here: it fails, and a person can send it again.
    Returns whether anything differed, and the runs it stopped. The caller commits, then calls
    `engine.stopped` for each of them.
    """
    template = next((t for t in templates if t.slug == workspace.industry_template), None)
    if template is None:
        raise Conflict("Only a demo business can be put back: this one was not made from a template.")
    changed = 0
    mine = workspace.id
    if workspace.is_stopped:
        held = await session.scalars(
            select(Delivery).where(Delivery.workspace_id == mine, Delivery.status == "waiting")
        )
        for delivery in held.all():
            delivery.status = "failed"
            delivery.last_error = "Stop was holding this when the demo was put back."
            decision = await session.get(StreamDecision, delivery.decision_id)
            record(session, "delivery_failed", SYSTEM, workspace, decision, app=delivery.app, status="failed")
    for statement in (
        delete(AutomationRule).where(AutomationRule.workspace_id == mine),
        delete(WebAnswer).where(WebAnswer.workspace_id == mine),
        delete(ConnectedApp).where(ConnectedApp.workspace_id == mine),
        delete(Workflow).where(Workflow.workspace_id == mine),
        update(TrainedModel)
        .where(TrainedModel.workspace_id == mine, TrainedModel.status == "live")
        .values(status="past"),
        delete(AnchorRow).where(AnchorRow.workspace_id == mine, AnchorRow.source != "seed"),
        update(AnchorRow)
        .where(AnchorRow.workspace_id == mine, AnchorRow.is_enabled.is_(False))
        .values(is_enabled=True),
        # The correction is gone, so its order can be corrected again.
        update(StreamDecision)
        .where(StreamDecision.workspace_id == mine, StreamDecision.ground_truth_label.is_not(None))
        .values(ground_truth_label=None),
    ):
        changed += (await session.execute(statement)).rowcount
    runs = await engine.stop_open(session, workspace)
    changed += len(runs)

    # Version 1 is the seed: a change adds a version and never edits one.
    seed = await session.scalar(select(Policy).where(Policy.workspace_id == mine, Policy.version == 1))
    policy = await active_policy(session, workspace)
    settings = {
        column.name: getattr(seed, column.name)
        for column in Policy.__table__.columns
        if column.name not in ("id", "created_at", "workspace_id", "version", "is_active")
    }
    if any(getattr(policy, name) != value for name, value in settings.items()):
        policy.is_active = False
        session.add(Policy(workspace_id=mine, version=policy.version + 1, **settings))
        changed += 1
    levers = [lever.model_dump() for lever in template.controllable_levers]
    if workspace.controllable_levers != levers or workspace.is_stopped:
        workspace.controllable_levers = levers
        workspace.is_stopped = False
        changed += 1
    return changed > 0, runs


async def restore_idle(
    sessions: async_sessionmaker[AsyncSession], datasets_dir: Path, now: datetime, engine: Engine
) -> None:
    """For the heartbeat: a public demo nobody has changed for 60 minutes goes back to its seed."""
    templates = load_templates(datasets_dir)
    async with sessions() as session:
        demos = list(
            await session.scalars(
                select(Workspace).where(
                    Workspace.owner_team_id.is_(None), Workspace.owner_guest_hash.is_(None)
                )
            )
        )
        for workspace in demos:
            last = await session.scalar(
                select(func.max(Activity.created_at)).where(
                    Activity.workspace_id == workspace.id, Activity.actor_kind != "system"
                )
            )
            if last is None:
                continue
            if now - utc(last) < IDLE:
                continue
            changed, runs = await restore(session, workspace, templates, engine)
            if changed:
                record(session, "rules_changed", SYSTEM, workspace, restored=True)
                await session.commit()
                for run in runs:
                    engine.stopped(run, workspace.slug)
