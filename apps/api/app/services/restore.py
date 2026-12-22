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
    Policy,
    StreamDecision,
    TrainedModel,
    Workflow,
    Workspace,
)
from app.schemas.seed import SeedTemplate
from app.services.access import SYSTEM
from app.services.activity import record, utc
from app.services.seeder import load_templates
from app.services.workspaces import Conflict, active_policy

IDLE = timedelta(minutes=60)


def seeded_policy(template: SeedTemplate, version: int) -> Policy:
    """The policy a template starts with, with every setting it leaves at the table's default."""
    defaults = {
        column.name: column.default.arg
        for column in Policy.__table__.columns
        if column.name in ("risk_threshold", "ood_threshold", "execution_mode", "auto_approve_max_cost_usd")
    }
    return Policy(
        version=version,
        natural_language_rules=template.natural_language_policy,
        target_column=template.target_column,
        regression_column=template.regression_column,
        class_definitions=template.class_descriptions,
        safe_classes=template.safe_classes,
        **defaults,
    )


async def restore(session: AsyncSession, workspace: Workspace, templates: list[SeedTemplate]) -> bool:
    """Rules, limit, mode, stop switch, workflows, apps, live models, examples and corrections.

    Returns whether anything differed. The caller commits.
    """
    template = next((t for t in templates if t.slug == workspace.industry_template), None)
    if template is None:
        raise Conflict("Only a demo business can be put back: this one was not made from a template.")
    changed = 0
    mine = workspace.id
    for statement in (
        delete(AutomationRule).where(AutomationRule.workspace_id == mine),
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

    policy = await active_policy(session, workspace)
    seeded = seeded_policy(template, policy.version + 1)
    levers = [lever.model_dump() for lever in template.controllable_levers]
    settings = [
        column.name
        for column in Policy.__table__.columns
        if column.name not in ("id", "created_at", "workspace_id", "version", "is_active")
    ]
    if any(getattr(policy, name) != getattr(seeded, name) for name in settings):
        policy.is_active = False
        seeded.workspace_id = mine
        session.add(seeded)
        changed += 1
    if workspace.controllable_levers != levers or workspace.is_stopped:
        workspace.controllable_levers = levers
        workspace.is_stopped = False
        changed += 1
    return changed > 0


async def restore_idle(sessions: async_sessionmaker[AsyncSession], datasets_dir: Path, now: datetime) -> None:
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
            if now - utc(last) >= IDLE and await restore(session, workspace, templates):
                record(session, "rules_changed", SYSTEM, workspace, restored=True)
                await session.commit()
