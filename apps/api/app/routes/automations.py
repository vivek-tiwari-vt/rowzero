"""Automation rules, the stop switch and putting a demo back."""

from uuid import UUID

from fastapi import APIRouter, Request

from app.models.entities import AutomationRule
from app.routes.deps import RuleChanger, Who
from app.schemas.api import WorkspaceSummary
from app.schemas.automations import (
    AutomationCreate,
    AutomationOrder,
    AutomationOut,
    AutomationPreview,
    AutomationTry,
    AutomationUpdate,
    StopSwitch,
)
from app.services import automations, deliveries
from app.services.access import is_owner
from app.services.activity import record
from app.services.restore import restore
from app.services.seeder import load_templates
from app.services.workspaces import get_owned, get_workspace, summary

router = APIRouter()


@router.get("/workspaces/{slug}/automations")
async def list_rules(slug: str, request: Request, who: Who) -> list[AutomationOut]:
    """In the order they are tried."""
    async with request.app.state.sessions() as session:
        return await automations.rules_out(session, await get_workspace(session, slug, who))


@router.post("/workspaces/{slug}/automations", status_code=201)
async def add_rule(slug: str, body: AutomationCreate, request: Request, who: RuleChanger) -> AutomationOut:
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        rule = await automations.add_rule(session, who, workspace, body)
        await session.commit()
        return await automations.rule_out(session, workspace, rule.id)


@router.put("/workspaces/{slug}/automations/order")
async def order_rules(
    slug: str, body: AutomationOrder, request: Request, who: RuleChanger
) -> list[AutomationOut]:
    async with request.app.state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        await automations.order_rules(session, who, workspace, body.ids)
        await session.commit()
        return await automations.rules_out(session, workspace)


@router.post("/workspaces/{slug}/automations/try")
async def try_rule(slug: str, body: AutomationTry, request: Request, who: Who) -> AutomationPreview:
    """What a rule would have changed. Stores nothing."""
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        return await automations.preview(session, workspace, body, state.settings.auto_start_ceiling_usd)


@router.patch("/automations/{automation_id}")
async def change_rule(
    automation_id: UUID, body: AutomationUpdate, request: Request, who: RuleChanger
) -> AutomationOut:
    async with request.app.state.sessions() as session:
        rule, workspace = await get_owned(session, AutomationRule, automation_id, who)
        await automations.change_rule(session, who, rule, workspace, body)
        await session.commit()
        return await automations.rule_out(session, workspace, rule.id)


@router.delete("/automations/{automation_id}", status_code=204)
async def remove_rule(automation_id: UUID, request: Request, who: RuleChanger) -> None:
    async with request.app.state.sessions() as session:
        rule, workspace = await get_owned(session, AutomationRule, automation_id, who)
        record(session, "automation_removed", who, workspace, outcome=rule.outcome)
        await session.delete(rule)
        await session.commit()


@router.put("/workspaces/{slug}/stop")
async def stop_switch(slug: str, body: StopSwitch, request: Request, who: RuleChanger) -> WorkspaceSummary:
    """While stopped nothing starts and nothing is sent; releasing sends what was held."""
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        held = []
        if workspace.is_stopped != body.is_stopped:
            workspace.is_stopped = body.is_stopped
            record(session, "stop_pressed" if body.is_stopped else "stop_released", who, workspace)
            await session.commit()
            if not body.is_stopped:
                held = await deliveries.waiting_of(session, workspace)
        out = await summary(session, workspace, is_owner(workspace, who))
    await state.sender.send(held)
    return out


@router.post("/workspaces/{slug}/restore")
async def restore_demo(slug: str, request: Request, who: RuleChanger) -> WorkspaceSummary:
    """Puts a demo business back as it was seeded. The orders the seed left waiting wait again, and what
    answering them made goes, record lines included. Orders that are none of its own rows go. The others stay."""
    state = request.app.state
    async with state.sessions() as session:
        workspace = await get_workspace(session, slug, who)
        templates = load_templates(state.settings.datasets_dir)
        changed, runs = await restore(session, workspace, templates, state.workflows)
        if changed:
            record(session, "rules_changed", who, workspace, restored=True)
            await session.commit()
            for run in runs:
                state.workflows.stopped(run, workspace.slug)
        return await summary(session, workspace, is_owner(workspace, who))
