"""Puts a demo business back as it was seeded. Its orders and its record stay."""

from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.entities import (
    Activity,
    AnchorRow,
    AutomationRule,
    ConnectedApp,
    Delivery,
    DemoSeed,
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
from app.services.activity import record, seeded_until, utc
from app.services.replay_rows import back_to_seed
from app.services.seeder import load_templates
from app.services.workflows import Engine
from app.services.workspaces import Conflict, active_policy

IDLE = timedelta(minutes=60)
# How long a demo that is being seeded is left alone: its seeded state is stored last.
SEEDING = timedelta(hours=24)
# What a business made from a template holds before anything is added.
AS_TEMPLATE = {"policy_version": 1, "rules": [], "live": [], "added": [], "switched_off": [], "answered": []}


async def rules_held(session: AsyncSession, workspace: Workspace) -> list[dict[str, Any]]:
    rules = await session.scalars(
        select(AutomationRule)
        .where(AutomationRule.workspace_id == workspace.id)
        .order_by(AutomationRule.position, AutomationRule.id)
    )
    return [
        {
            "id": str(rule.id),
            "position": rule.position,
            "is_enabled": rule.is_enabled,
            "conditions": rule.conditions,
            "outcome": rule.outcome,
        }
        for rule in rules
    ]


async def seeded_state(session: AsyncSession, workspace: Workspace) -> dict[str, Any]:
    """What `restore` will return this business to, if it is stored as the business's `DemoSeed`."""
    mine = workspace.id

    async def ids(column: Any, *wanted: Any) -> list[str]:
        return [str(found) for found in await session.scalars(select(column).where(*wanted))]

    return {
        "policy_version": (await active_policy(session, workspace)).version,
        "rules": await rules_held(session, workspace),
        "live": await ids(TrainedModel.id, TrainedModel.workspace_id == mine, TrainedModel.status == "live"),
        "added": await ids(AnchorRow.id, AnchorRow.workspace_id == mine, AnchorRow.source != "seed"),
        "switched_off": await ids(
            AnchorRow.id, AnchorRow.workspace_id == mine, AnchorRow.is_enabled.is_(False)
        ),
        "answered": await ids(
            StreamDecision.id,
            StreamDecision.workspace_id == mine,
            StreamDecision.ground_truth_label.is_not(None),
        ),
    }


async def restore(
    session: AsyncSession, workspace: Workspace, templates: list[SeedTemplate], engine: Engine
) -> tuple[bool, list[WorkflowRun]]:
    """Rules, limit, mode, stop switch, workflows and their open runs, apps, live models, examples, corrections
    and the answers to found pages; and no order of a seeded demo is left that is none of its own rows.

    They go back to what `make demo-seed` left, or to the template where the business was never seeded.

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
    kept = await session.scalar(select(DemoSeed.state).where(DemoSeed.workspace_id == mine)) or AS_TEMPLATE
    live, added, switched_off, answered = (
        [UUID(found) for found in kept[name]] for name in ("live", "added", "switched_off", "answered")
    )
    if await rules_held(session, workspace) != kept["rules"]:
        await session.execute(delete(AutomationRule).where(AutomationRule.workspace_id == mine))
        session.add_all(
            AutomationRule(**rule | {"id": UUID(rule["id"])}, workspace_id=mine) for rule in kept["rules"]
        )
        changed += 1
    models = update(TrainedModel).where(TrainedModel.workspace_id == mine)
    anchors = update(AnchorRow).where(AnchorRow.workspace_id == mine)
    for statement in (
        delete(WebAnswer).where(WebAnswer.workspace_id == mine),
        delete(ConnectedApp).where(ConnectedApp.workspace_id == mine),
        delete(Workflow).where(Workflow.workspace_id == mine),
        # The others first: one job has one live model at a time.
        models.where(TrainedModel.status == "live", TrainedModel.id.not_in(live)).values(status="past"),
        models.where(TrainedModel.status != "live", TrainedModel.id.in_(live)).values(status="live"),
        delete(AnchorRow).where(
            AnchorRow.workspace_id == mine, AnchorRow.source != "seed", AnchorRow.id.not_in(added)
        ),
        anchors.where(AnchorRow.is_enabled.is_(False), AnchorRow.id.not_in(switched_off)).values(
            is_enabled=True
        ),
        anchors.where(AnchorRow.is_enabled, AnchorRow.id.in_(switched_off)).values(is_enabled=False),
        # The correction is gone, so its order can be corrected again.
        update(StreamDecision)
        .where(
            StreamDecision.workspace_id == mine,
            StreamDecision.ground_truth_label.is_not(None),
            StreamDecision.id.not_in(answered),
        )
        .values(ground_truth_label=None),
    ):
        changed += (await session.execute(statement)).rowcount
    runs = await engine.stop_open(session, workspace)
    changed += len(runs)
    if seeded := (await seeded_until(session)).get(mine):
        originals = len(template.stream)
        changed += await back_to_seed(session, workspace, originals, seeded, strangers_only=True)

    # A change adds a version and never edits one, so the seeded settings are still there.
    seed = await session.scalar(
        select(Policy).where(Policy.workspace_id == mine, Policy.version == kept["policy_version"])
    )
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


async def public_demos(session: AsyncSession) -> list[Workspace]:
    return list(
        await session.scalars(
            select(Workspace)
            .where(Workspace.owner_team_id.is_(None), Workspace.owner_guest_hash.is_(None))
            .order_by(Workspace.slug)
        )
    )


async def is_idle(session: AsyncSession, workspace: Workspace, now: datetime) -> bool:
    """Whether nobody has changed this business for 60 minutes. False for one nobody ever changed."""
    last = await session.scalar(
        select(func.max(Activity.created_at)).where(
            Activity.workspace_id == workspace.id, Activity.actor_kind != "system"
        )
    )
    return last is not None and now - utc(last) >= IDLE


async def being_seeded(session: AsyncSession, workspace: Workspace, now: datetime) -> bool:
    """Rules but no seeded state yet, and something happened within a day: `make demo-seed` is at work."""
    mine = workspace.id
    if await session.scalar(select(DemoSeed.id).where(DemoSeed.workspace_id == mine)):
        return False
    if not await session.scalar(
        select(AutomationRule.id).where(AutomationRule.workspace_id == mine).limit(1)
    ):
        return False
    newest = await session.scalar(select(func.max(Activity.created_at)).where(Activity.workspace_id == mine))
    return newest is not None and now - utc(newest) < SEEDING


async def restore_idle(
    sessions: async_sessionmaker[AsyncSession], datasets_dir: Path, now: datetime, engine: Engine
) -> None:
    """For the heartbeat: a public demo nobody has changed for 60 minutes goes back to its seed."""
    templates = load_templates(datasets_dir)
    async with sessions() as session:
        for workspace in await public_demos(session):
            if not await is_idle(session, workspace, now) or await being_seeded(session, workspace, now):
                continue
            changed, runs = await restore(session, workspace, templates, engine)
            if changed:
                record(session, "rules_changed", SYSTEM, workspace, restored=True)
                await session.commit()
                for run in runs:
                    engine.stopped(run, workspace.slug)
